import { app, BrowserWindow, dialog, globalShortcut, ipcMain, screen, shell } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import { MacroExecutionResult, MacroStepType } from '../src/shared/types';
import { MkConfig, MkFiredEvent, MkSaveResult } from '../src/shared/mk';
import { normalizeWindowsPathForMatch } from '../src/shared/programLaunch';
import { WindowsMacroExecutor } from './services/WindowsMacroExecutor';
import { MkConfigStore } from './services/MkConfigStore';
import { HotkeyService } from './services/HotkeyService';
import { keySender } from './services/KeySender';
import { programKeyboard } from './services/KeyboardProgrammer';

let mainWindow: BrowserWindow | null = null;
let widgetWindow: BrowserWindow | null = null;
let store: MkConfigStore;
let config: MkConfig;
const executor = new WindowsMacroExecutor();
const hotkeys = new HotkeyService(handleTrigger);

const isDev = process.env.RMC_ELECTRON_DEV === 'true';

function approvedSet(cfg: MkConfig): Set<string> {
  return new Set(cfg.approvedExecutables.map((p) => normalizeWindowsPathForMatch(p)));
}

/** LAUNCH_APP 단계는 파일 선택 창으로 승인된 경로만 실행한다 */
function findUnapprovedExecutable(cfg: MkConfig, slotId: string): string | null {
  const slot = cfg.slots.find((s) => s.id === slotId);
  if (!slot?.macro) return null;
  const approved = approvedSet(cfg);
  for (const step of slot.macro.steps) {
    if (step.type === MacroStepType.LAUNCH_APP && step.appPath?.trim()) {
      if (!approved.has(normalizeWindowsPathForMatch(step.appPath))) return step.appPath;
    }
  }
  return null;
}

async function runSlot(slotId: string): Promise<MacroExecutionResult | null> {
  const slot = config.slots.find((s) => s.id === slotId);
  if (!slot?.macro || slot.macro.steps.length === 0) return null;
  const bad = findUnapprovedExecutable(config, slotId);
  if (bad) {
    return {
      success: false,
      macroId: slot.macro.id,
      macroName: slot.macro.name,
      executedBy: 'PC_AGENT',
      isSimulated: false,
      stepsExecuted: 0,
      durationMs: 0,
      errorMessage: `승인되지 않은 실행 파일입니다. 파일 선택 창으로 다시 지정해 주세요: ${bad}`,
      timestamp: new Date().toISOString(),
    };
  }
  return executor.executeMacro(slot.macro);
}

async function handleTrigger(slotId: string, accelerator: string): Promise<void> {
  let result: MacroExecutionResult | null = null;
  let note: string | undefined;
  try {
    result = await runSlot(slotId);
    if (!result) note = '매크로가 비어 있습니다.';
  } catch (err) {
    note = err instanceof Error ? err.message : String(err);
  }
  const evt: MkFiredEvent = { slotId, accelerator, at: new Date().toISOString(), result, note };
  mainWindow?.webContents.send('mk:fired', evt);
  widgetWindow?.webContents.send('mk:fired', evt);
}

interface WidgetState {
  open: boolean;
  x?: number;
  y?: number;
}

const widgetStatePath = () => path.join(app.getPath('userData'), 'widget.json');

function readWidgetState(): WidgetState {
  try {
    return JSON.parse(fs.readFileSync(widgetStatePath(), 'utf-8'));
  } catch {
    return { open: false };
  }
}

function writeWidgetState(state: WidgetState): void {
  try {
    fs.writeFileSync(widgetStatePath(), JSON.stringify(state));
  } catch {
    // 위치 저장 실패는 무시
  }
}

/** 항상 위에 떠 있는 작은 창. 켜짐 여부와 위치를 기억한다 */
function createWidget(): void {
  const { x, y } = readWidgetState();
  // 저장된 위치의 모니터가 없어졌으면 기본 위치를 쓴다
  const visible =
    x !== undefined &&
    y !== undefined &&
    screen.getAllDisplays().some(({ workArea: a }) => x >= a.x && x < a.x + a.width && y >= a.y && y < a.y + a.height);
  widgetWindow = new BrowserWindow({
    width: 380,
    height: 270,
    ...(visible ? { x, y } : {}),
    frame: false,
    resizable: true,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    backgroundColor: '#0f172a',
    title: '매크로 키보드 위젯',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  if (isDev) void widgetWindow.loadURL('http://localhost:3000/#widget');
  else void widgetWindow.loadFile(path.join(__dirname, '..', '..', 'dist', 'index.html'), { hash: 'widget' });
  widgetWindow.on('moved', () => {
    const [wx, wy] = widgetWindow!.getPosition();
    writeWidgetState({ open: true, x: wx, y: wy });
  });
  widgetWindow.on('closed', () => {
    widgetWindow = null;
  });
}

function toggleWidget(): void {
  const state = readWidgetState();
  if (widgetWindow) {
    writeWidgetState({ ...state, open: false });
    widgetWindow.close();
  } else {
    writeWidgetState({ ...state, open: true });
    createWidget();
  }
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 780,
    minWidth: 900,
    minHeight: 600,
    title: '12키 매크로 키보드',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  mainWindow.setMenuBarVisibility(false);
  if (isDev) {
    void mainWindow.loadURL('http://localhost:3000');
  } else {
    void mainWindow.loadFile(path.join(__dirname, '..', '..', 'dist', 'index.html'));
  }
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) createWindow();
    else {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    store = new MkConfigStore(app.getPath('userData'));
    config = store.load();
    hotkeys.apply(config);
    keySender.warmUp();

    ipcMain.handle('mk:load', () => config);
    ipcMain.handle('mk:toggleWidget', () => toggleWidget());
    ipcMain.handle('mk:openMain', () => {
      if (!mainWindow) createWindow();
      else {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.focus();
      }
    });

    // 키 감지 중에는 전역 단축키를 풀어야 눌린 키가 화면까지 전달된다
    ipcMain.handle('mk:capture', (_evt, on: boolean) => {
      if (on) hotkeys.unregisterAll();
      else hotkeys.apply(config);
    });

    ipcMain.handle('mk:save', (_evt, next: MkConfig): MkSaveResult => {
      // 승인 목록은 main 프로세스만 관리한다 (화면이 들고 있는 값은 파일 선택 전의 것일 수 있음)
      const saved = store.save({ ...next, approvedExecutables: config.approvedExecutables });
      if (!saved.ok) return { ok: false, error: saved.error, registration: [] };
      config = store.load();
      const registration = hotkeys.apply(config);
      widgetWindow?.webContents.send('mk:config', config);
      return { ok: true, registration };
    });

    ipcMain.handle('mk:programKeyboard', async (_evt, includeKnobs: boolean) => {
      if (!mainWindow) return { ok: false, error: '창이 없습니다.' };
      const choice = await dialog.showMessageBox(mainWindow, {
        type: 'warning',
        buttons: ['취소', '키보드에 쓰기'],
        defaultId: 0,
        cancelId: 0,
        message: includeKnobs ? '키 12개와 노브 2개의 설정을 덮어쓸까요?' : '키 12개의 설정을 덮어쓸까요?',
        detail: '키보드에 저장된 기존 설정(레이어 1~3)은 읽어 둘 수 없어 되돌릴 수 없습니다.',
      });
      if (choice.response !== 1) return { ok: false, error: '취소했습니다.' };
      return programKeyboard(includeKnobs === true);
    });

    ipcMain.handle('mk:run', (_evt, slotId: string) => runSlot(String(slotId)));

    ipcMain.handle('mk:pickExecutable', async () => {
      if (!mainWindow) return null;
      const res = await dialog.showOpenDialog(mainWindow, {
        title: '실행할 프로그램 선택',
        properties: ['openFile'],
        filters: [{ name: '실행 파일', extensions: ['exe', 'lnk'] }],
      });
      if (res.canceled || res.filePaths.length === 0) return null;
      let picked = res.filePaths[0];
      // 바로가기(.lnk)는 실행기가 받지 않으므로 대상 실행 파일로 바꾼다
      if (/\.lnk$/i.test(picked)) {
        try {
          picked = shell.readShortcutLink(picked).target;
        } catch {
          // 읽지 못하면 원래 경로를 두고, 실행 시 오류 메시지로 안내
        }
      }
      if (!approvedSet(config).has(normalizeWindowsPathForMatch(picked))) {
        config = { ...config, approvedExecutables: [...config.approvedExecutables, picked] };
        store.save(config);
      }
      return picked;
    });

    createWindow();
    if (readWidgetState().open) createWidget();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('will-quit', () => {
    hotkeys.unregisterAll();
    globalShortcut.unregisterAll();
    keySender.dispose();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
