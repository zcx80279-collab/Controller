import { contextBridge, ipcRenderer } from 'electron';
import {
  AppConfig,
  DeviceCompactConfig,
  ImageUploadProgressEvent,
  MacroDefinition,
  PageImageUploadPayload,
  ProgramLaunchTestRequest,
  RoundMacroDesktopAPI,
} from '../src/shared/types';
import type {
  FirmwareBuildProgressEvent,
  FirmwareBuildRequest,
  FirmwareFlashProgressEvent,
  FirmwareFlashRequest,
  FirmwareImageRole,
  FirmwareInstallMode,
  FirmwareSelectionState,
} from '../src/shared/firmware';

/**
 * Restricted preload bridge.
 * Renderer has ZERO access to Node.js APIs, filesystem, child_process, or serialport.
 */
const api: RoundMacroDesktopAPI = {
  runtime: 'electron-windows',
  platform: process.platform,
  appVersion: '2.2.0',
  device: {
    listPorts: () => ipcRenderer.invoke('rmc:device:listPorts'),
    connect: (portPath: string) => ipcRenderer.invoke('rmc:device:connect', portPath),
    disconnect: () => ipcRenderer.invoke('rmc:device:disconnect'),
    testConnection: () => ipcRenderer.invoke('rmc:device:testConnection'),
    getInfo: () => ipcRenderer.invoke('rmc:device:getInfo'),
    getStatus: () => ipcRenderer.invoke('rmc:device:getStatus'),
    applyConfig: (payload: DeviceCompactConfig) =>
      ipcRenderer.invoke('rmc:device:applyConfig', payload),
    getDeviceConfig: () => ipcRenderer.invoke('rmc:device:getDeviceConfig'),
    resetDeviceConfig: () => ipcRenderer.invoke('rmc:device:resetDeviceConfig'),
    uploadPageImage: (payload: PageImageUploadPayload) =>
      ipcRenderer.invoke('rmc:device:uploadPageImage', payload),
    clearPageImage: (pageIndex: number) =>
      ipcRenderer.invoke('rmc:device:clearPageImage', pageIndex),
    onImageUploadProgress: (callback: (event: ImageUploadProgressEvent) => void) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        data: ImageUploadProgressEvent
      ) => {
        callback(data);
      };
      ipcRenderer.on('rmc:device:imageUploadProgress', listener);
      return () => {
        ipcRenderer.removeListener('rmc:device:imageUploadProgress', listener);
      };
    },
    onConnectionEvent: (callback) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        data: { type: 'disconnected' | 'reconnected' | 'error' | 'macro_event' | 'traffic'; payload?: unknown }
      ) => {
        callback(data);
      };
      ipcRenderer.on('rmc:device:event', listener);
      return () => {
        ipcRenderer.removeListener('rmc:device:event', listener);
      };
    },
  },
  config: {
    load: () => ipcRenderer.invoke('rmc:config:load'),
    save: (config: AppConfig) => ipcRenderer.invoke('rmc:config:save', config),
    exportToFile: (config: AppConfig) => ipcRenderer.invoke('rmc:config:exportToFile', config),
    importFromFile: () => ipcRenderer.invoke('rmc:config:importFromFile'),
  },
  macro: {
    executeOnPc: (macro: MacroDefinition) =>
      ipcRenderer.invoke('rmc:macro:executeOnPc', macro),
    executeSavedMacro: (macroId: string, slotIndex?: number) =>
      ipcRenderer.invoke('rmc:macro:executeSavedMacro', macroId, slotIndex),
    browseExecutable: () => ipcRenderer.invoke('rmc:macro:browseExecutable'),
    browseDirectory: () => ipcRenderer.invoke('rmc:macro:browseDirectory'),
    validateProgramPath: (appPath: string, workingDir?: string) =>
      ipcRenderer.invoke('rmc:macro:validateProgramPath', appPath, workingDir),
    testLaunchProgram: (request: ProgramLaunchTestRequest) =>
      ipcRenderer.invoke('rmc:macro:testLaunchProgram', request),
  },
  firmware: {
    detectTools: () => ipcRenderer.invoke('rmc:firmware:detectTools'),
    detectBuildTools: () => ipcRenderer.invoke('rmc:firmware:detectBuildTools'),
    browseFirmware: (mode: FirmwareInstallMode) =>
      ipcRenderer.invoke('rmc:firmware:browseFirmware', mode),
    browseSingleImage: (role: FirmwareImageRole) =>
      ipcRenderer.invoke('rmc:firmware:browseSingleImage', role),
    inspectSelection: (selection: FirmwareSelectionState) =>
      ipcRenderer.invoke('rmc:firmware:inspectSelection', selection),
    startFlash: (request: FirmwareFlashRequest) =>
      ipcRenderer.invoke('rmc:firmware:startFlash', request),
    cancelFlash: () => ipcRenderer.invoke('rmc:firmware:cancelFlash'),
    onProgress: (callback: (event: FirmwareFlashProgressEvent) => void) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        data: FirmwareFlashProgressEvent
      ) => {
        callback(data);
      };
      ipcRenderer.on('rmc:firmware:progress', listener);
      return () => {
        ipcRenderer.removeListener('rmc:firmware:progress', listener);
      };
    },
    startBuild: (request: FirmwareBuildRequest) =>
      ipcRenderer.invoke('rmc:firmware:startBuild', request),
    cancelBuild: () => ipcRenderer.invoke('rmc:firmware:cancelBuild'),
    onBuildProgress: (callback: (event: FirmwareBuildProgressEvent) => void) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        data: FirmwareBuildProgressEvent
      ) => {
        callback(data);
      };
      ipcRenderer.on('rmc:firmware:buildProgress', listener);
      return () => {
        ipcRenderer.removeListener('rmc:firmware:buildProgress', listener);
      };
    },
  },
  app: {
    setBackgroundTrayEnabled: (enabled: boolean) =>
      ipcRenderer.invoke('rmc:app:setBackgroundTrayEnabled', enabled),
  },
};

contextBridge.exposeInMainWorld('roundMacroAPI', api);
