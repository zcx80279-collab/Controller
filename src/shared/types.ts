export const CONFIG_SCHEMA_VERSION = '2.2.0';
export const PROTOCOL_VERSION = '2.0';
export const DISPLAY_WIDTH = 360;
export const DISPLAY_HEIGHT = 360;
export const DISPLAY_RADIUS = 180;

import type {
  BrowseFirmwareResult,
  BrowseSingleFirmwareImageResult,
  FirmwareBuildProgressEvent,
  FirmwareBuildRequest,
  FirmwareBuildResult,
  FirmwareBuildToolStatus,
  FirmwareFlashProgressEvent,
  FirmwareFlashRequest,
  FirmwareFlashResult,
  FirmwareImageRole,
  FirmwareInstallMode,
  FirmwareSelectionState,
  FirmwareToolStatus,
  FirmwareValidationReport,
} from './firmware';

export enum MacroExecutionMode {
  /** Executed directly by ESP32-S3 over USB HID Keyboard (requires TinyUSB Composite HID+CDC) */
  DEVICE_HID = 'DEVICE_HID',
  /** ESP32-S3 emits MACRO_EVENT over USB CDC; Windows PC app executes whitelisted SendInput / program launch */
  PC_AGENT = 'PC_AGENT',
  /** Prefer ESP32-S3 USB HID if available; fall back to PC_AGENT over USB CDC (key/delay macros only) */
  HYBRID = 'HYBRID',
}

export enum MacroStepType {
  KEY_TAP = 'KEY_TAP',
  KEY_COMBO = 'KEY_COMBO',
  DELAY = 'DELAY',
  LAUNCH_APP = 'LAUNCH_APP',
  OPEN_URL = 'OPEN_URL',
  MOUSE_CLICK = 'MOUSE_CLICK',
  MOUSE_MOVE = 'MOUSE_MOVE',
  MOUSE_SCROLL = 'MOUSE_SCROLL',
  SWITCH_TO_MOUSE_MODE = 'SWITCH_TO_MOUSE_MODE',
}

export enum LayoutPreset {
  RADIAL_4_CENTER = 'RADIAL_4_CENTER',
  RADIAL_6_CENTER = 'RADIAL_6_CENTER',
  RADIAL_8_CENTER = 'RADIAL_8_CENTER',
  CUSTOM_ZONES = 'CUSTOM_ZONES',
}

export type CustomZoneStyle = 'INVISIBLE' | 'OUTLINE' | 'TINTED' | 'SOLID';

export interface CustomZoneRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ButtonIconOverlay {
  /** Transparent PNG/WebP data URL placed over this button or custom zone */
  dataUrl: string;
  /** Relative scale multiplier (0.2 - 2.0, default 0.72) */
  scale: number;
  /** Fine horizontal offset in 360x360 display pixels (-60 .. 60) */
  offsetX: number;
  /** Fine vertical offset in 360x360 display pixels (-60 .. 60) */
  offsetY: number;
  /** Opacity (0.1 - 1.0, default 1.0) */
  opacity?: number;
}

export interface BackgroundImageAsset {
  /** Deterministic content hash ID used to skip redundant USB uploads */
  imageId: string;
  /** Cropped 360x360 PNG/WebP data URL stored in PC config & export packages */
  dataUrl: string;
  /** Optional crop/pan metadata for re-editing */
  fit?: {
    scale: number;
    offsetX: number;
    offsetY: number;
  };
}

export enum ConnectionState {
  DISCONNECTED = 'DISCONNECTED',
  SCANNING = 'SCANNING',
  CONNECTING = 'CONNECTING',
  CONNECTED = 'CONNECTED',
  RECONNECTING = 'RECONNECTING',
  ERROR = 'ERROR',
}

export enum ProtocolCommand {
  HELLO = 'HELLO',
  GET_INFO = 'GET_INFO',
  GET_STATUS = 'GET_STATUS',
  SET_CONFIG = 'SET_CONFIG',
  GET_CONFIG = 'GET_CONFIG',
  RESET_CONFIG = 'RESET_CONFIG',
  ACK = 'ACK',
  ERROR = 'ERROR',
  /** Device-to-PC notification when a PC_AGENT macro button is pressed on the touchscreen */
  MACRO_EVENT = 'MACRO_EVENT',
  /** Chunked atomic background image transfer commands (360x360 RGB565 per page) */
  IMAGE_UPLOAD_BEGIN = 'IMAGE_UPLOAD_BEGIN',
  IMAGE_UPLOAD_CHUNK = 'IMAGE_UPLOAD_CHUNK',
  IMAGE_UPLOAD_END = 'IMAGE_UPLOAD_END',
  IMAGE_CLEAR = 'IMAGE_CLEAR',
  /** Wi-Fi provisioning & status commands */
  WIFI_SCAN = 'WIFI_SCAN',
  WIFI_GET_STATUS = 'WIFI_GET_STATUS',
  WIFI_SET_CONFIG = 'WIFI_SET_CONFIG',
  WIFI_DISCONNECT = 'WIFI_DISCONNECT',
}

export type DeviceTransportKind = 'USB' | 'WIFI';

export interface WifiApCandidate {
  ssid: string;
  rssi: number;
  secure: boolean;
}

export interface WifiDeviceStatus {
  supported: boolean;
  enabled: boolean;
  connected: boolean;
  connecting: boolean;
  ssid: string;
  savedSsid: string;
  ip: string;
  mac: string;
  rssi: number;
  hostname: string;
  port: number;
  clientConnected: boolean;
  lastError?: string;
}

export interface WifiHostCandidate {
  host: string;
  port: number;
  source: 'MDNS' | 'SUBNET_SCAN' | 'SAVED';
  deviceName?: string;
  latencyMs?: number;
}

export interface CalendarEventItem {
  uid: string;
  summary: string;
  startIso: string;
  endIso?: string;
  allDay: boolean;
}

export interface CalendarSyncConfig {
  icsUrl: string;
  enabled: boolean;
  refreshIntervalSec: number;
  headerLabel?: string;
  accentColor?: string;
  backgroundColor?: string;
  sameDayMode?: 'REMAINING_TIME' | 'D_DAY';
  showNextEvent?: boolean;
}

export enum LogLevel {
  INFO = 'INFO',
  WARN = 'WARN',
  ERROR = 'ERROR',
  TX = 'TX',
  RX = 'RX',
}

export type ModifierKey = 'CTRL' | 'SHIFT' | 'ALT' | 'WIN';

export interface MacroStep {
  id: string;
  type: MacroStepType;
  /** Whitelisted canonical key code (e.g., 'KeyC', 'Enter', 'F5') */
  key?: string;
  /** Modifiers for KEY_COMBO */
  modifiers?: ModifierKey[];
  /** Delay duration in milliseconds (10 - 10000ms) */
  delayMs?: number;
  /** Optional post-step execution delay in milliseconds (0 - 5000ms) */
  delayAfterMs?: number;
  /** Display name of Windows program (for LAUNCH_APP) */
  appName?: string;
  /** Full Windows executable (.exe) path (for LAUNCH_APP, stored on PC only) */
  appPath?: string;
  /** Separated argument array passed with shell: false (for LAUNCH_APP) */
  appArgs?: string[];
  /** Optional working directory path (for LAUNCH_APP) */
  workingDir?: string;
  /** Web page URL (for OPEN_URL) */
  url?: string;
  /** Mouse button for MOUSE_CLICK */
  mouseButton?: 'LEFT' | 'RIGHT' | 'MIDDLE';
  /** Mouse action type for MOUSE_CLICK */
  mouseAction?: 'CLICK' | 'DOUBLE_CLICK' | 'DOWN' | 'UP';
  /** Mouse X coordinate or relative delta */
  mouseX?: number;
  /** Mouse Y coordinate or relative delta */
  mouseY?: number;
  /** Move type for MOUSE_MOVE */
  mouseMoveType?: 'ABSOLUTE' | 'RELATIVE';
  /** Scroll delta for MOUSE_SCROLL */
  scrollDelta?: number;
}

export interface MacroDefinition {
  id: string;
  name: string;
  description: string;
  executionMode: MacroExecutionMode;
  category?: string;
  isFavorite?: boolean;
  steps: MacroStep[];
  createdAt: string;
  updatedAt: string;
}

export interface CircularButtonConfig {
  /** Slot index 0 = center, 1..N = outer radial sectors or custom zone indices */
  slotIndex: number;
  id: string;
  label: string;
  shortLabel: string;
  accentColor: string;
  macroId: string | null;
  enabled: boolean;
  /** Custom rectangular touch hitbox on 360x360 display (used when layout === CUSTOM_ZONES) */
  rect?: CustomZoneRect;
  /** Visual rendering mode on device for CUSTOM_ZONES (default: 'INVISIBLE') */
  zoneStyle?: CustomZoneStyle;
  /** Whether to show border glow feedback on touch (default: true, individually toggleable) */
  touchFeedbackEnabled?: boolean;
  /** Whether to render text label on device in CUSTOM_ZONES */
  showLabel?: boolean;
  /** Optional transparent PNG icon placed over this button/zone */
  icon?: ButtonIconOverlay | null;
}

export enum SlotTransitionMode {
  CIRCULAR = 'CIRCULAR',
  STOP_AT_ENDS = 'STOP_AT_ENDS',
}

export interface MacroSlotPage {
  slotIndex: number; // 1, 2, 3
  name: string;
  /** Per-page layout (independent across pages 1..3) */
  layout?: LayoutPreset;
  /** Per-page background color */
  backgroundColor?: string;
  /** Per-page 360x360 background image */
  backgroundImage?: BackgroundImageAsset | null;
  buttons: CircularButtonConfig[];
}

export interface ProfileDefinition {
  id: string;
  name: string;
  description: string;
  layout: LayoutPreset;
  backgroundColor: string;
  /** 3 macro slot pages (1, 2, 3) */
  macroSlots: MacroSlotPage[];
  /** Currently active macro slot index (1, 2, or 3) */
  activeMacroSlotIndex: number;
  /** Active button array accessor for backward compatibility */
  buttons: CircularButtonConfig[];
  createdAt: string;
  updatedAt: string;
}

export interface PresetButtonMapping {
  /** Outer button slot index 1..6 */
  slotIndex: number;
  label: string;
  shortLabel: string;
  accentColor: string;
  macroId: string | null;
  enabled: boolean;
}

export interface ShortcutPreset {
  id: string;
  name: string;
  /** Explicit target application / environment where shortcuts apply */
  targetApp: string;
  description: string;
  isBuiltIn: boolean;
  buttons: PresetButtonMapping[];
  createdAt: string;
  updatedAt: string;
}

export interface ExportedPresetPackage {
  format: 'roundmacro-preset-v1';
  exportedAt: string;
  preset: ShortcutPreset;
  macros: MacroDefinition[];
}

export interface AppConfig {
  schemaVersion: string;
  activeProfileId: string;
  profiles: ProfileDefinition[];
  macros: MacroDefinition[];
  macroFolders?: string[];
  shortcutPresets?: ShortcutPreset[];
  activePresetId?: string | null;
  preferences: {
    autoReconnect: boolean;
    reconnectIntervalMs: number;
    preferredPortPath: string | null;
    hidPreferredWhenAvailable: boolean;
    macroTestMode: boolean;
    slotTransitionMode: SlotTransitionMode;
    mouseCursorSpeed: number;
    /** Keep lightweight Windows system tray running when window is closed so PC_AGENT/LAUNCH_APP macros keep working */
    backgroundTrayEnabled?: boolean;
    /** Configurable Pomodoro focus duration in minutes (1..180, default 25) */
    pomodoroFocusMin?: number;
    /** Configurable Pomodoro break duration in minutes (1..60, default 5) */
    pomodoroBreakMin?: number;
  };
  lastModifiedAt: string;
  lastAppliedToDeviceAt: string | null;
}

export interface DeviceCompactButton {
  slot: number;
  label: string;
  color: string;
  enabled: boolean;
  macroId: string | null;
  mode: MacroExecutionMode;
  rect?: CustomZoneRect;
  style?: CustomZoneStyle;
  touchFeedback?: boolean;
  showLabel?: boolean;
  steps: Array<{
    t: 'TAP' | 'COMBO' | 'DELAY';
    hid?: number;
    mod?: number;
    ms?: number;
  }>;
}

export interface DeviceCompactPage {
  slotIndex: number; // 1, 2, 3
  name: string;
  layout: LayoutPreset;
  backgroundColor: string;
  backgroundImageId: string | null;
  buttons: DeviceCompactButton[];
}

/** Compact payload transferred to ESP32-S3 LittleFS/NVS storage */
export interface DeviceCompactConfig {
  schemaVersion: string;
  profileId: string;
  profileName: string;
  /** Active page layout (maintained for backward compatibility) */
  layout: LayoutPreset;
  backgroundColor: string;
  backgroundImageId?: string | null;
  activePageIndex?: number;
  slotTransitionMode?: SlotTransitionMode;
  testMode?: boolean;
  mouseCursorSpeed?: number;
  pomodoroFocusMin?: number;
  pomodoroBreakMin?: number;
  /** Active page buttons (maintained for backward compatibility) */
  buttons: DeviceCompactButton[];
  /** Full multi-page configuration (1..3) for standalone swipe & execution on ESP32-S3 */
  pages?: DeviceCompactPage[];
}

export interface ImageUploadProgressEvent {
  pageIndex: number;
  sentChunks: number;
  totalChunks: number;
  percent: number;
  stage: 'PREPARING' | 'UPLOADING' | 'VERIFYING' | 'DONE' | 'ERROR';
  message?: string;
}

export interface PageImageUploadPayload {
  pageIndex: number; // 1, 2, 3
  imageId: string;
  totalBytes: number;
  crc32: number;
  chunks: string[];
}

export interface UsbPortCandidate {
  path: string;
  manufacturer?: string;
  serialNumber?: string;
  vendorId?: string;
  productId?: string;
  friendlyName?: string;
  isSupportedTarget: boolean;
  transportType: 'ELECTRON_SERIAL' | 'WEB_SERIAL';
}

export interface DeviceInfo {
  deviceName: string;
  boardModel: string;
  mcu: string;
  firmwareVersion: string;
  protocolVersion: string;
  serialNumber: string;
  displayResolution: string;
  usbMode: 'TINYUSB_CDC_HID' | 'HW_CDC_ONLY' | 'UNKNOWN';
  hidSupported: boolean;
  storageType: string;
  hardwareVerified: boolean;
  pageImageIds?: string[];
  activePageIndex?: number;
}

export interface DeviceStatus {
  uptimeMs: number;
  activeProfileId: string;
  configSchemaVersion: string;
  hasStoredConfig: boolean;
  displayReady: boolean;
  touchReady: boolean;
  hidReady: boolean;
  freeHeapBytes: number;
  freePsramBytes: number;
  lastErrorCode: string | null;
  testMode?: boolean;
  activePageIndex?: number;
  pageImageIds?: string[];
}

export interface ProtocolErrorPayload {
  code: string;
  message: string;
  recoverable: boolean;
}

export interface ProtocolMessage<T = Record<string, unknown>> {
  version: string;
  requestId: string;
  command: ProtocolCommand;
  timestampMs: number;
  data?: T;
  error?: ProtocolErrorPayload;
}

export interface MacroStepTrace {
  stepIndex: number;
  type: MacroStepType;
  label: string;
  simulatedDelayMs: number;
  actualExecuted?: boolean;
  pid?: number;
}

export interface LaunchedProgramInfo {
  appName: string;
  appPath: string;
  pid?: number;
}

export interface MacroExecutionResult {
  success: boolean;
  macroId: string;
  macroName: string;
  executedBy: 'DEVICE_HID' | 'PC_AGENT' | 'TEST_MODE' | 'DRY_RUN_PREVIEW' | 'BROWSER_UNSUPPORTED';
  isTestMode?: boolean;
  isSimulated?: boolean;
  stepsExecuted: number;
  durationMs: number;
  stepTraces?: MacroStepTrace[];
  launchedPrograms?: LaunchedProgramInfo[];
  switchToMouseMode?: boolean;
  errorMessage?: string;
  timestamp: string;
}

export interface BrowseExecutableResult {
  ok: boolean;
  canceled?: boolean;
  appPath?: string;
  appName?: string;
  workingDir?: string;
  error?: string;
}

export interface BrowseDirectoryResult {
  ok: boolean;
  canceled?: boolean;
  dirPath?: string;
  error?: string;
}

export interface ProgramPathCheckResult {
  ok: boolean;
  exists: boolean;
  isFile: boolean;
  isExe: boolean;
  accessible: boolean;
  workingDirValid: boolean;
  error?: string;
}

export interface ProgramLaunchTestRequest {
  macroId?: string;
  appName?: string;
  appPath: string;
  appArgs?: string[];
  workingDir?: string;
}

export interface ProgramLaunchTestResult {
  ok: boolean;
  executedBy: 'PC_AGENT' | 'TEST_MODE' | 'BROWSER_UNSUPPORTED';
  isSimulated: boolean;
  appName: string;
  appPath: string;
  pid?: number;
  durationMs: number;
  errorCode?: string;
  errorMessage?: string;
  timestamp: string;
}

export interface DiagnosticLogEntry {
  id: string;
  timestamp: string;
  level: LogLevel;
  source:
    | 'DeviceManager'
    | 'MacroEngine'
    | 'ProfileManager'
    | 'PresetManager'
    | 'ConfigManager'
    | 'DisplayManager'
    | 'DiagnosticsManager'
    | 'FirmwareManager'
    | 'Protocol';
  message: string;
  details?: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

export interface LastCommResult {
  command: ProtocolCommand | null;
  requestId: string | null;
  success: boolean | null;
  latencyMs: number | null;
  timestamp: string | null;
  summary: string;
}

/**
 * Restricted IPC bridge exposed via Electron preload (`contextBridge.exposeInMainWorld`).
 * Renderer NEVER accesses Node.js, fs, serialport, or child_process directly.
 */
export interface RoundMacroDesktopAPI {
  runtime: 'electron-windows';
  platform: string;
  appVersion: string;
  device: {
    listPorts: () => Promise<UsbPortCandidate[]>;
    connect: (portPath: string) => Promise<{ ok: boolean; info?: DeviceInfo; error?: string }>;
    connectWifi: (host: string, port?: number) => Promise<{ ok: boolean; info?: DeviceInfo; error?: string }>;
    discoverWifiDevices: () => Promise<WifiHostCandidate[]>;
    disconnect: () => Promise<{ ok: boolean }>;
    testConnection: () => Promise<{ ok: boolean; latencyMs?: number; error?: string }>;
    getInfo: () => Promise<{ ok: boolean; info?: DeviceInfo; error?: string }>;
    getStatus: () => Promise<{ ok: boolean; status?: DeviceStatus; error?: string }>;
    applyConfig: (payload: DeviceCompactConfig) => Promise<{ ok: boolean; error?: string }>;
    getDeviceConfig: () => Promise<{ ok: boolean; config?: DeviceCompactConfig; error?: string }>;
    resetDeviceConfig: () => Promise<{ ok: boolean; error?: string }>;
    uploadPageImage: (payload: PageImageUploadPayload) => Promise<{ ok: boolean; error?: string }>;
    clearPageImage: (pageIndex: number) => Promise<{ ok: boolean; error?: string }>;
    wifiScan: () => Promise<{ ok: boolean; networks?: WifiApCandidate[]; error?: string }>;
    wifiGetStatus: () => Promise<{ ok: boolean; wifi?: WifiDeviceStatus; error?: string }>;
    wifiSetConfig: (payload: {
      ssid: string;
      password: string;
      autoConnect: boolean;
    }) => Promise<{ ok: boolean; wifi?: WifiDeviceStatus; error?: string }>;
    wifiDisconnect: (clearSaved?: boolean) => Promise<{ ok: boolean; wifi?: WifiDeviceStatus; error?: string }>;
    onImageUploadProgress: (callback: (event: ImageUploadProgressEvent) => void) => () => void;
    onConnectionEvent: (callback: (event: { type: 'disconnected' | 'reconnected' | 'error' | 'macro_event' | 'traffic'; payload?: unknown }) => void) => () => void;
  };
  app?: {
    setBackgroundTrayEnabled: (enabled: boolean) => Promise<{ ok: boolean }>;
  };
  calendar?: {
    getConfig: () => Promise<{ ok: boolean; config?: CalendarSyncConfig; error?: string }>;
    saveConfig: (config: CalendarSyncConfig) => Promise<{ ok: boolean; error?: string }>;
    fetchEvents: (
      icsUrl: string
    ) => Promise<{ ok: boolean; events?: CalendarEventItem[]; error?: string }>;
  };
  config: {
    load: () => Promise<{ ok: boolean; config?: AppConfig; error?: string }>;
    save: (config: AppConfig) => Promise<{ ok: boolean; error?: string }>;
    exportToFile: (config: AppConfig) => Promise<{ ok: boolean; filePath?: string; error?: string }>;
    importFromFile: () => Promise<{ ok: boolean; config?: AppConfig; error?: string }>;
  };
  macro: {
    executeOnPc: (macro: MacroDefinition) => Promise<MacroExecutionResult>;
    executeSavedMacro: (macroId: string, slotIndex?: number) => Promise<MacroExecutionResult>;
    browseExecutable: () => Promise<BrowseExecutableResult>;
    browseDirectory: () => Promise<BrowseDirectoryResult>;
    validateProgramPath: (appPath: string, workingDir?: string) => Promise<ProgramPathCheckResult>;
    testLaunchProgram: (request: ProgramLaunchTestRequest) => Promise<ProgramLaunchTestResult>;
  };
  firmware: {
    detectTools: () => Promise<FirmwareToolStatus>;
    detectBuildTools: () => Promise<FirmwareBuildToolStatus>;
    browseFirmware: (mode: FirmwareInstallMode) => Promise<BrowseFirmwareResult>;
    browseSingleImage: (role: FirmwareImageRole) => Promise<BrowseSingleFirmwareImageResult>;
    inspectSelection: (selection: FirmwareSelectionState) => Promise<FirmwareValidationReport>;
    startFlash: (request: FirmwareFlashRequest) => Promise<FirmwareFlashResult>;
    cancelFlash: () => Promise<{ ok: boolean; error?: string }>;
    onProgress: (callback: (event: FirmwareFlashProgressEvent) => void) => () => void;
    startBuild: (request: FirmwareBuildRequest) => Promise<FirmwareBuildResult>;
    cancelBuild: () => Promise<{ ok: boolean; error?: string }>;
    onBuildProgress: (callback: (event: FirmwareBuildProgressEvent) => void) => () => void;
  };
}

declare global {
  interface Window {
    roundMacroAPI?: RoundMacroDesktopAPI;
  }
}
