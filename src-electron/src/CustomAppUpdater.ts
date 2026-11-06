import electronUpdater from "electron-updater"
const { autoUpdater } = electronUpdater
// Or MacUpdater, AppImageUpdater
import log from 'electron-log'
import { app, ipcMain } from "electron";
import { ApiBridgeKeys } from "./ApiBridgeKeys";

let updateUrl: string;
ipcMain.handle("update-url", (e, url) => {
    updateUrl = url;
})

log.transports.file.level = "debug"
autoUpdater.logger = log;
autoUpdater.on('checking-for-update', () => {
    log.info('Checking for update...');
});

autoUpdater.on('update-available', (info) => {
    log.info('Update available:', info);
});

autoUpdater.on('update-not-available', (info) => {
    log.info('Update not available:', info);
});

autoUpdater.on('error', (err) => {
    log.error('Update error:', err);
});

// autoUpdater.on('download-progress', (info) => {
//     log.info('download-progress:', info);
// });

autoUpdater.on('update-downloaded', (info) => {
    log.info('Update downloaded, restarting...');
    //不直接退出，而是由用户决定是否安装
    webContents?.send(ApiBridgeKeys.UpdatePackageDownloadedKey, info)
    // autoUpdater.quitAndInstall();
});

// 监听渲染进程的 install 事件，触发退出应用并安装
ipcMain.handle(ApiBridgeKeys.InstallUpdatePackageKey, () => autoUpdater.quitAndInstall());

let webContents: Electron.WebContents;
let checkTimer: ReturnType<typeof setTimeout> | undefined;

const canCheckForUpdates = () => app.isPackaged && !process.windowsStore && !process.mas

export const checkForUpdates = async (mainWebContents: Electron.WebContents) => {
    if (!canCheckForUpdates()) {
        return
    }
    if (checkTimer !== undefined) {
        clearTimeout(checkTimer)
        checkTimer = undefined
    }
    checkTimer = setTimeout(async () => {
        checkTimer = undefined
        if (updateUrl) {
            await internalCheckForUpdates(mainWebContents)
            return
        }
        await checkForUpdates(mainWebContents)
    }, 1000)
}

const internalCheckForUpdates = async (mainWebContents: Electron.WebContents) => {
    webContents = mainWebContents
    log.info('checkForUpdates, url', updateUrl);
    if (!updateUrl) {
        return;
    }
    const options = {
        requestHeaders: {
            // Any request headers to include here
        },
        provider: "generic" as const,
        url: updateUrl
    }
    autoUpdater.setFeedURL(options)
    autoUpdater.disableWebInstaller = true;

    // 检测是否有更新包并通知
    autoUpdater.checkForUpdatesAndNotify().catch();
}
