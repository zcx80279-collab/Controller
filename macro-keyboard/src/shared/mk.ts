import type { MacroDefinition, MacroExecutionResult } from './types';

/** 12키 + 2노브 매크로 키보드의 슬롯 정의 */
export type SlotGroup = 'key' | 'knob';

export interface MkSlot {
  id: string;
  label: string;
  group: SlotGroup;
  /** Electron globalShortcut accelerator (예: "F13", "Ctrl+Shift+F14", "VolumeUp"). 빈 문자열이면 미할당 */
  accelerator: string;
  macro: MacroDefinition | null;
}

export interface MkConfig {
  version: 1;
  /** 전역 단축키 수신 on/off */
  enabled: boolean;
  slots: MkSlot[];
  /** 파일 선택 창으로 승인된 실행 파일 경로(정규화 전 원본) */
  approvedExecutables: string[];
}

export interface MkRegistrationStatus {
  slotId: string;
  accelerator: string;
  ok: boolean;
  error?: string;
}

export interface MkSaveResult {
  ok: boolean;
  error?: string;
  registration: MkRegistrationStatus[];
}

export interface MkFiredEvent {
  slotId: string;
  accelerator: string;
  at: string;
  result: MacroExecutionResult | null;
  note?: string;
}

/** 키보드 상의 배치: 4열 x 3행 키 + 노브 2개(각각 좌회전/우회전/누름) */
export const KEY_ROWS = 3;
export const KEY_COLS = 4;

export const KNOB_ACTIONS = [
  { suffix: 'L', label: '좌회전' },
  { suffix: 'R', label: '우회전' },
  { suffix: 'P', label: '누름' },
] as const;

export function createDefaultSlots(): MkSlot[] {
  const slots: MkSlot[] = [];
  for (let i = 0; i < KEY_ROWS * KEY_COLS; i++) {
    slots.push({
      id: `key${i + 1}`,
      label: `키 ${i + 1}`,
      group: 'key',
      accelerator: `Ctrl+Alt+Shift+F${1 + i}`,
      macro: null,
    });
  }
  for (const knob of [1, 2]) {
    for (const action of KNOB_ACTIONS) {
      slots.push({
        id: `knob${knob}${action.suffix}`,
        label: `노브 ${knob} ${action.label}`,
        group: 'knob',
        accelerator: '',
        macro: null,
      });
    }
  }
  return slots;
}

/** "키보드에 쓰기"가 써 넣는 값과 같은 받을 키: 키 Ctrl+Alt+Shift+F1~F12, 노브 Ctrl+Alt+Shift+1~6 */
export function withProgrammedKeys(slots: MkSlot[], includeKnobs: boolean): MkSlot[] {
  const defaults = createDefaultSlots();
  let knob = 1;
  return slots.map((s, i) => {
    if (s.group === 'key') return { ...s, accelerator: defaults[i].accelerator };
    return includeKnobs ? { ...s, accelerator: `Ctrl+Alt+Shift+${knob++}` } : s;
  });
}

export function createDefaultConfig(): MkConfig {
  return { version: 1, enabled: true, slots: createDefaultSlots(), approvedExecutables: [] };
}

/** 노브 등에서 쓰이는 Electron 미디어 단축키 */
export const MEDIA_ACCELERATORS: { value: string; label: string }[] = [
  { value: 'VolumeUp', label: '볼륨 업' },
  { value: 'VolumeDown', label: '볼륨 다운' },
  { value: 'VolumeMute', label: '음소거' },
  { value: 'MediaNextTrack', label: '다음 곡' },
  { value: 'MediaPreviousTrack', label: '이전 곡' },
  { value: 'MediaPlayPause', label: '재생/일시정지' },
  { value: 'MediaStop', label: '정지' },
];

/** 브라우저 KeyboardEvent.code → Electron accelerator 키 이름. 지원 안 되면 null */
export function codeToAcceleratorKey(code: string): string | null {
  if (/^F([1-9]|1\d|2[0-4])$/.test(code)) return code;
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  const map: Record<string, string> = {
    ArrowUp: 'Up',
    ArrowDown: 'Down',
    ArrowLeft: 'Left',
    ArrowRight: 'Right',
    Space: 'Space',
    Enter: 'Enter',
    Tab: 'Tab',
    Backspace: 'Backspace',
    Delete: 'Delete',
    Insert: 'Insert',
    Home: 'Home',
    End: 'End',
    PageUp: 'PageUp',
    PageDown: 'PageDown',
    AudioVolumeUp: 'VolumeUp',
    AudioVolumeDown: 'VolumeDown',
    AudioVolumeMute: 'VolumeMute',
    MediaTrackNext: 'MediaNextTrack',
    MediaTrackPrevious: 'MediaPreviousTrack',
    MediaPlayPause: 'MediaPlayPause',
    MediaStop: 'MediaStop',
  };
  return map[code] ?? null;
}

export interface MkApi {
  load(): Promise<MkConfig>;
  save(config: MkConfig): Promise<MkSaveResult>;
  programKeyboard(includeKnobs: boolean): Promise<{ ok: boolean; error?: string }>;
  setCapture(on: boolean): Promise<void>;
  toggleWidget(): Promise<void>;
  openMain(): Promise<void>;
  onConfig(cb: (config: MkConfig) => void): () => void;
  runSlot(slotId: string): Promise<MacroExecutionResult | null>;
  pickExecutable(): Promise<string | null>;
  onFired(cb: (evt: MkFiredEvent) => void): () => void;
}

declare global {
  interface Window {
    mk?: MkApi;
  }
}
