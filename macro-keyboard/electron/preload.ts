import { contextBridge, ipcRenderer } from 'electron';
import type { MkApi, MkFiredEvent } from '../src/shared/mk';

const api: MkApi = {
  load: () => ipcRenderer.invoke('mk:load'),
  save: (config) => ipcRenderer.invoke('mk:save', config),
  programKeyboard: (includeKnobs) => ipcRenderer.invoke('mk:programKeyboard', includeKnobs),
  setCapture: (on) => ipcRenderer.invoke('mk:capture', on),
  toggleWidget: () => ipcRenderer.invoke('mk:toggleWidget'),
  openMain: () => ipcRenderer.invoke('mk:openMain'),
  onConfig: (cb) => {
    const handler = (_evt: Electron.IpcRendererEvent, config: Parameters<typeof cb>[0]) => cb(config);
    ipcRenderer.on('mk:config', handler);
    return () => ipcRenderer.removeListener('mk:config', handler);
  },
  runSlot: (slotId) => ipcRenderer.invoke('mk:run', slotId),
  pickExecutable: () => ipcRenderer.invoke('mk:pickExecutable'),
  onFired: (cb) => {
    const handler = (_evt: Electron.IpcRendererEvent, payload: MkFiredEvent) => cb(payload);
    ipcRenderer.on('mk:fired', handler);
    return () => ipcRenderer.removeListener('mk:fired', handler);
  },
};

contextBridge.exposeInMainWorld('mk', api);
