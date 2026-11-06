import { app, BrowserWindow, Menu, WebContents } from 'electron';
import path from 'path';
import { serve } from './server'
import { createWindow, getExtension, supportFileExtensions } from './WindowLayout'
import fs from 'fs'

app.commandLine.appendSwitch('disable-renderer-backgrounding')
let mainWindow: BrowserWindow;
let mainWebContents: WebContents | undefined
let loadURL: any;
let startFilePath: string | undefined;
const setupUserDataPath = () => {
  const userDataPath = path.join(app.getPath('appData'), 'keepcape');
  if (!fs.existsSync(userDataPath)) {
    fs.mkdirSync(userDataPath);
  }
  app.setPath("userData", userDataPath)
}

setupUserDataPath();
const isFirstInstance = app.requestSingleInstanceLock()

/** file:// 没有 host，渲染进程里的 getCurrentBaseUrl 会直接抛错。必须在 app ready 之前注册。 */
const createRendererLoader = () => serve({
  directory: path.resolve(__dirname, `../renderer/main_window`),
  scheme: "keepcape",
  hostname: "electron.localhost",
  standard: true
});

// 确保单例
if (process.platform === 'darwin') {
  loadURL = createRendererLoader();
  app.on("open-file", (event, url) => {
    event.preventDefault();
    if (app.isReady()) {
      if (mainWindow && !mainWindow.isDestroyed()) {
        openFile(url);
      }
      else {
        startFilePath = url;
        if (BrowserWindow.getAllWindows().length === 0) {
          createWindow(loadURL, startFilePath).then((r) => {
            mainWindow = r.mainWindow;
            mainWebContents = r.mainWebContents;
            startFilePath = undefined
          })
        }
      }
    }
    else {
      startFilePath = url;
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow(loadURL, startFilePath).then((r) => {
          mainWindow = r.mainWindow;
          mainWebContents = r.mainWebContents;
          startFilePath = undefined
        })
      }
    }
  });
}
else {
  if (isFirstInstance) {
    loadURL = createRendererLoader();

    const argv = process.argv;
    const filePath = argv[argv.length - 1];
    if (filePath) {
      const extension = getExtension(filePath, true);
      if (extension && supportFileExtensions.includes(extension)) {
        startFilePath = filePath;
      }
    }

    app.on('second-instance', (event, commandLine, workingDirectory, additionalData: any) => {
      if (mainWindow) {
        if (mainWindow.isMinimized()) {
          mainWindow.restore()
        }
        if (mainWindow.isVisible()) {
          mainWindow.focus()
        } else {
          mainWindow.show()
        }
        
        if (commandLine) {
          const filePath = commandLine.find(x => {
            const ext = getExtension(x, true);
            return ext !== null && supportFileExtensions.includes(ext);
          })
          if (filePath) {
            openFile(filePath)
          }
        }
      }
    })
  }
  else {
    app.exit(0);
  }
}

const openFile = (filePath: string) => {
  if (filePath) {
    const lastDotPosition = filePath.lastIndexOf(".");
    const extension = filePath.substring(lastDotPosition).toLowerCase();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWebContents?.send("requestOpenFile", { fileHandle: filePath, extension: extension, region: 'major', options: {} })
      if (mainWindow.isMinimized()) {
        mainWindow.restore()
      }
      if (mainWindow.isVisible()) {
        mainWindow.focus()
      } else {
        mainWindow.show()
      }
    }
  }
}

/** macOS 需保留 Edit 菜单，Command+C/V/A 等快捷键才能生效；Windows/Linux 继续隐藏菜单栏 */
const setupApplicationMenu = () => {
  if (process.platform === 'darwin') {
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { role: 'appMenu' },
      { role: 'editMenu' },
    ]));
  } else {
    Menu.setApplicationMenu(null);
  }
};

setupApplicationMenu();

app.on('window-all-closed', () => {
  app.quit();
});

app.on('activate', async () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow(loadURL, startFilePath).then((r) => {
      mainWindow = r.mainWindow;
      mainWebContents = r.mainWebContents;
      startFilePath = undefined
    })
  }
});

app.on('ready', () => {
  createWindow(loadURL, startFilePath).then((r) => {
    mainWindow = r.mainWindow;
    mainWebContents = r.mainWebContents;
    startFilePath = undefined
  })
});
