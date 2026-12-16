import { app, BrowserWindow, dialog, globalShortcut, ipcMain } from 'electron';
import * as path from 'path';
import { MacroExecutionResult, MacroStepType } from '../src/shared/types';
import { MkConfig, MkFiredEvent, MkSaveResult } from '../src/shared/mk';
import { normalizeWindowsPathForMatch } from '../src/shared/programLaunch';
import { WindowsMacroExecutor } from './services/WindowsMacroExecutor';
import { MkConfigStore } from './services/MkConfigStore';
import { HotkeyService } from './services/HotkeyService';

let mainWindow: BrowserWindow | null = null;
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
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    store = new MkConfigStore(app.getPath('userData'));
    config = store.load();
    hotkeys.apply(config);

    ipcMain.handle('mk:load', () => config);

    ipcMain.handle('mk:save', (_evt, next: MkConfig): MkSaveResult => {
      const saved = store.save(next);
      if (!saved.ok) return { ok: false, error: saved.error, registration: [] };
      config = store.load();
      const registration = hotkeys.apply(config);
      return { ok: true, registration };
    });

    ipcMain.handle('mk:run', (_evt, slotId: string) => runSlot(String(slotId)));

    ipcMain.handle('mk:pickExecutable', async () => {
      if (!mainWindow) return null;
      const res = await dialog.showOpenDialog(mainWindow, {
        title: '실행할 프로그램 선택',
        properties: ['openFile'],
        filters: [{ name: '실행 파일', extensions: ['exe', 'bat', 'cmd', 'lnk'] }],
      });
      if (res.canceled || res.filePaths.length === 0) return null;
      const picked = res.filePaths[0];
      if (!approvedSet(config).has(normalizeWindowsPathForMatch(picked))) {
        config = { ...config, approvedExecutables: [...config.approvedExecutables, picked] };
        store.save(config);
      }
      return picked;
    });

    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('will-quit', () => {
    hotkeys.unregisterAll();
    globalShortcut.unregisterAll();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
