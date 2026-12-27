import { contextBridge, ipcRenderer } from 'electron';

export interface LasDesktopApi {
  isDesktop: true;
  getAppInfo: () => Promise<{
    version: string;
    port: number;
    dataRoot: string;
    isPackaged: boolean;
  }>;
  openDataFolder: () => Promise<string>;
}

const api: LasDesktopApi = {
  isDesktop: true,
  getAppInfo: () => ipcRenderer.invoke('las:get-app-info'),
  openDataFolder: () => ipcRenderer.invoke('las:open-data-folder'),
};

contextBridge.exposeInMainWorld('lasDesktop', api);
