import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, shell, Tray } from 'electron';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { resolvePortablePaths } from '../src/server/paths';
import { startStudioServer, type StudioServerHandle } from '../src/server/standalone';

// Enable immediate audio playback so TTS + lip-sync never waits for a first click.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let serverHandle: StudioServerHandle | null = null;
let isQuitting = false;
let hasShownTrayHint = false;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showMainWindow();
  });
}

function getPaths() {
  return resolvePortablePaths({
    isPackaged: app.isPackaged,
    appPath: app.getAppPath(),
    resourcesPath: process.resourcesPath,
    execPath: process.execPath,
  });
}

function resolveTrayIcon(): Electron.NativeImage {
  const paths = getPaths();
  const candidates = [
    join(paths.resourcesRoot, 'icon.png'),
    join(__dirname, 'icon.png'),
    join(paths.appRoot, 'electron', 'icon.png'),
  ];
  for (const p of candidates) {
    if (existsSync(p)) {
      const img = nativeImage.createFromPath(p);
      if (!img.isEmpty()) return img.resize({ width: 16, height: 16 });
    }
  }
  return nativeImage.createEmpty();
}

function resolveWindowIcon(): Electron.NativeImage | undefined {
  const paths = getPaths();
  const candidates = [
    join(paths.resourcesRoot, 'icon.png'),
    join(__dirname, 'icon.png'),
    join(paths.appRoot, 'electron', 'icon.png'),
  ];
  for (const p of candidates) {
    if (existsSync(p)) {
      const img = nativeImage.createFromPath(p);
      if (!img.isEmpty()) return img;
    }
  }
  return undefined;
}

function showMainWindow(): void {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function createTray(dataRoot: string): void {
  if (tray) return;
  tray = new Tray(resolveTrayIcon());
  tray.setToolTip('芙兰朵露 · Layered Avatar Studio');

  const menu = Menu.buildFromTemplate([
    {
      label: '显示主窗口',
      click: () => showMainWindow(),
    },
    {
      label: '隐藏到托盘',
      click: () => mainWindow?.hide(),
    },
    { type: 'separator' },
    {
      label: '打开数据目录 (models / memory / config)',
      click: () => {
        void shell.openPath(dataRoot);
      },
    },
    {
      label: '打开原作者项目主页',
      click: () => {
        void shell.openExternal('https://github.com/ushifuton/layered-avatar-studio');
      },
    },
    { type: 'separator' },
    {
      label: '退出程序',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(menu);
  tray.on('double-click', () => showMainWindow());
}

function createMainWindow(url: string): BrowserWindow {
  const win = new BrowserWindow({
    width: 1120,
    height: 820,
    minWidth: 720,
    minHeight: 560,
    title: 'Layered Avatar Studio · 芙兰朵露便携版',
    icon: resolveWindowIcon(),
    backgroundColor: '#121216',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      autoplayPolicy: 'no-user-gesture-required',
    },
  });

  win.once('ready-to-show', () => {
    win.show();
  });

  // Clicking the window close button minimizes to the system tray (Option B).
  // Only choosing "退出程序" from the tray menu terminates the app and HTTP server.
  win.on('close', event => {
    if (!isQuitting) {
      event.preventDefault();
      win.hide();
      if (tray && !hasShownTrayHint && process.platform === 'win32') {
        hasShownTrayHint = true;
        tray.displayBalloon({
          title: 'Layered Avatar Studio',
          content: '已最小化到系统托盘，右键托盘图标可重新打开或彻底退出。',
        });
      }
    }
  });

  win.on('closed', () => {
    mainWindow = null;
  });

  win.webContents.setWindowOpenHandler(({ url: targetUrl }) => {
    if (/^https?:\/\//i.test(targetUrl) && !targetUrl.startsWith(url)) {
      void shell.openExternal(targetUrl);
    }
    return { action: 'deny' };
  });

  void win.loadURL(url);
  return win;
}

async function shutdownServer(): Promise<void> {
  if (serverHandle) {
    const h = serverHandle;
    serverHandle = null;
    try {
      await h.close();
    } catch {
      // ignore close errors during exit
    }
  }
  if (tray) {
    tray.destroy();
    tray = null;
  }
}

app.whenReady().then(async () => {
  if (!gotLock) return;
  const paths = getPaths();

  ipcMain.handle('las:get-app-info', () => ({
    version: app.getVersion(),
    port: serverHandle?.port ?? 0,
    dataRoot: paths.dataRoot,
    isPackaged: app.isPackaged,
  }));
  ipcMain.handle('las:open-data-folder', () => shell.openPath(paths.dataRoot));

  try {
    serverHandle = await startStudioServer({
      paths,
      host: '127.0.0.1',
      preferredPort: 5183,
      log: {
        info: msg => console.log(msg),
        error: msg => console.error(msg),
      },
      onRequestShutdown: () => {
        isQuitting = true;
        app.quit();
      },
    });
  } catch (err) {
    dialog.showErrorBox(
      'Layered Avatar Studio 启动失败',
      `无法启动内置本地服务：\n${(err as Error).message}`,
    );
    isQuitting = true;
    app.quit();
    return;
  }

  createTray(paths.dataRoot);
  mainWindow = createMainWindow(serverHandle.url);
});

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('will-quit', event => {
  if (serverHandle) {
    event.preventDefault();
    void shutdownServer().finally(() => {
      app.exit(0);
    });
  }
});

app.on('window-all-closed', () => {
  if (isQuitting) {
    app.quit();
  }
});
