import { app, WebContentsView, BrowserWindow, dialog, Menu, shell, webContents, webFrame, WebContents, ipcMain, BrowserView } from 'electron';
import path from 'path';
import { ApiBridge } from './ApiBridge';
import { ApiBridgeKeys } from './ApiBridgeKeys';
import { checkForUpdates } from './CustomAppUpdater';
import { isAppDocumentUrl } from './appNavigation';
import { claimGoogleDrivePickerWindow } from './GoogleDrivePickerWindow';
import { installTrafficLights } from './trafficLights';

let mainWindow: BrowserWindow;
let contentView: WebContentsView | undefined
let sidebarView: WebContentsView | undefined
let sidebarContentView: WebContentsView | undefined
let sidebarWidthPercentage = 0;
let sidebarVisible = false;
let apiBridge: ApiBridge;
let mainWindowIsReady = false;
let currentContentUrl = ''
let sidebarTopUrl = '';
const aboutBlank = 'about:blank';

const DEFAULT_USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36 Edg/144.0.0.0';
let configuredUserAgent = DEFAULT_USER_AGENT;

const BAIDU_NETDISK_HOSTS = new Set(['pan.baidu.com', 'pcs.baidu.com', 'd.pcs.baidu.com']);

const isBaiduNetdiskRequest = (url: string | undefined) => {
    if (!url) {
        return false;
    }
    try {
        return BAIDU_NETDISK_HOSTS.has(new URL(url).hostname);
    } catch {
        return false;
    }
};

/** Linux/部分窗口管理器下 resize 后 content bounds 可能稍后才会稳定，延迟再对齐一次子视图 */
const LINUX_RESIZE_REFLOW_MS = 300;
let linuxResizeReflowTimer: ReturnType<typeof setTimeout> | undefined;

export const supportFileExtensions = ['.epub', '.pdf', '.fb2', '.azw3', '.mobi', '.txt']
export const createWindow = async (loadURL?: any, startFilePath?: string) => {
    if (mainWindowIsReady) {
        const mainWebContents = getWebContents(contentView ? contentView : mainWindow);
        return { mainWindow, mainWebContents };
    }
    mainWindowIsReady = true
    const defaultWidth = 850
    const defaultHeight = 600
    await app.whenReady();
    mainWindow = new BrowserWindow({
        width: defaultWidth,
        height: defaultHeight,
        titleBarStyle: "hidden",
        trafficLightPosition: { x: 10, y: 15 },
        webPreferences: {
            nodeIntegration: false,
            // contextIsolation:false,
            // webviewTag: true,
            webSecurity: false,
            backgroundThrottling: false,
            preload: path.join(__dirname, '../preload/preload.js')
        },
        icon: "./icons/icon.png",
        title: "Keepcape"
    });
    installTrafficLights(mainWindow);

    mainWindow.on('enter-full-screen', () => {
        (mainWindow as any)[ApiBridgeKeys.IsFullscreenKey] = "true";
        if (process.platform === 'linux' || process.platform === 'freebsd') {
            setBounds(mainWindow);
        }
        mainWindow.webContents.send("enter-full-screen")
    })
    mainWindow.on('leave-full-screen', () => {
        (mainWindow as any)[ApiBridgeKeys.IsFullscreenKey] = "false";
        resetLinuxWindowLayout()
        mainWindow.webContents.send("leave-full-screen")
    })

    mainWindow.on('maximize', () => {
       resetLinuxWindowLayout()
    })

    mainWindow.on('minimize', () => {
       resetLinuxWindowLayout()
    })

    mainWindow.on('unmaximize', () => {
        resetLinuxWindowLayout()
    })

    mainWindow.on('restore', () => {
        resetLinuxWindowLayout()
    })

    ipcMain.handle(ApiBridgeKeys.LinuxToggleMaximizeKey, () => {
        resetLinuxWindowLayout()
    })

    mainWindow.on('ready-to-show', () => {
        if (process.platform === 'darwin') {
            app.dock?.setIcon(path.join(__dirname, 'icons/icon-macos.png'))
        }
        mainWindow.maximize();
        setBounds(mainWindow);
    });
    mainWindow.webContents.session.webRequest.onBeforeSendHeaders((details, callback) => {
        const url = details.url?.toLowerCase()
        if (url?.startsWith("ws://") || url?.startsWith("wss://")) {
            // 设置全局 user-agent，解决 ws 连接 edge tts 问题；支持通过渲染进程 IPC 传入服务器配置覆盖
            details.requestHeaders['User-Agent'] = configuredUserAgent;
        }
        if (isBaiduNetdiskRequest(url)) {
            // 百度网盘列表和 dlink 下载都要求这个 User-Agent，渲染进程无法自行设置
            details.requestHeaders['User-Agent'] = 'pan.baidu.com';
        }
        callback({ requestHeaders: details.requestHeaders })
    })
    contentView = createWebContentsView();
    mainWindow.contentView.addChildView(contentView);
    createContextMenu(contentView.webContents, true);

    sidebarView = createWebContentsView();
    mainWindow.contentView.addChildView(sidebarView);
    createContextMenu(sidebarView.webContents, true);
    sidebarView.setBounds({ x: 0, y: 0, width: 0, height: 0 });

    sidebarContentView = createWebContentsView();
    mainWindow.contentView.addChildView(sidebarContentView);
    createContextMenu(sidebarContentView.webContents);

    setBounds(mainWindow);
    mainWindow.on('resize', () => {
        setBounds(mainWindow);
        if (process.platform === 'linux' || process.platform === 'freebsd') {
            if (linuxResizeReflowTimer !== undefined) {
                clearTimeout(linuxResizeReflowTimer);
            }
            linuxResizeReflowTimer = setTimeout(() => {
                linuxResizeReflowTimer = undefined;
                setBounds(mainWindow);
            }, LINUX_RESIZE_REFLOW_MS);
        }
    })

    ipcMain.handle(ApiBridgeKeys.SetUserAgentKey, (_event: unknown, userAgent: string) => {
        if (typeof userAgent === 'string' && userAgent.trim()) {
            configuredUserAgent = userAgent.trim();
        }
    });

    ipcMain.handle(ApiBridgeKeys.ChangeSidebarVisibleKey, (event: any, visible: boolean, percentage: number) => {
        sidebarVisible = visible;
        sidebarWidthPercentage = percentage;
        console.log('sidebarVisible', sidebarVisible, 'sidebarWidthPercentage', sidebarWidthPercentage)
        setBounds(mainWindow);
        //通知所有窗体侧边栏已经改变
        if (mainWindow.contentView.children) {
            for (const c of mainWindow.contentView.children) {
                if (c instanceof WebContentsView) {
                    c.webContents?.send(ApiBridgeKeys.SidebarVisibleChangedKey, visible)
                }
            }
        }

        mainWindow.webContents.send("sidebarWidthInitialized", percentage)
    })

    ipcMain.handle(ApiBridgeKeys.SidebarWidthChangeKey, (event: any, percentage: number) => {
        sidebarWidthPercentage = percentage;
        console.log('sidebarWidthPercentage', sidebarWidthPercentage)
        setBounds(mainWindow);
        //发送给主窗体，记录侧边栏宽度
        mainWebContents.send(ApiBridgeKeys.SidebarWidthChangeKey, percentage);
    })

    ipcMain.handle(ApiBridgeKeys.InitializeSidebarWidthKey, (event: any, percentage: number) => {
        sidebarWidthPercentage = percentage;
        setBounds(mainWindow);
        mainWindow.webContents.send("sidebarWidthInitialized", percentage)
    })

    ipcMain.handle(ApiBridgeKeys.GetSidebarWidthKey, async (event: any) => {
        return sidebarWidthPercentage ?? 0.4;
    })
    ipcMain.handle(ApiBridgeKeys.GoHomeKey, async (event: any) => {
        await loadSidebarUrl(sidebarContentView, aboutBlank);
    })
    ipcMain.handle(ApiBridgeKeys.StopLoadSidebarUrlKey, async (event: any) => {
        sidebarContentView?.webContents?.stop();
    })

    //侧边栏网址事件
    sidebarContentView.webContents.on('did-start-navigation', (e, url, isInPlace, isMainFrame) => {
        if (isMainFrame) {
            onUrlNavigate(url, true)
        }
    })
    sidebarContentView.webContents.on('did-navigate', (e, url) => {
        onUrlNavigate(url, true)
    })
    sidebarContentView.webContents.on('did-navigate-in-page', (e, url) => {
        onUrlNavigate(url, false)
    })
    sidebarContentView.webContents.on('dom-ready', async () => {
        const borderSize = 1;
        const scrollbarSize = 2 * borderSize + 8;
        const css = `body::-webkit-scrollbar{width:${scrollbarSize}px;height:${scrollbarSize}px;}body::-webkit-scrollbar-thumb{background-clip:padding-box;background-color:#777 !important;min-height:40px;padding-top:100px;border-radius:4px;border: ${borderSize}px solid transparent;}body::-webkit-scrollbar-track{background:#f1f1f1 !important;border-radius:4px;}@-moz-document url-prefix(){body{scrollbar-width:thin}}@-moz-document url-prefix(){body{scrollbar-color:#777777 #f1f1f1}}`;
        await sidebarContentView?.webContents.insertCSS(css);
    })
    sidebarContentView.webContents.on('did-finish-load', async () => {

        const faviconUrl = await sidebarContentView?.webContents.executeJavaScript(`(() => {const links = document.querySelectorAll('link[rel~="icon"]');return links.length ? links[0].href : null;})();`)
        const url = sidebarContentView?.webContents.getURL();
        const title = sidebarContentView?.webContents.getTitle();
        const isHomeUrl = url == sidebarTopUrl || url == aboutBlank;
        if (title == 'Load failed') {
            sidebarView?.webContents.send(ApiBridgeKeys.SidebarUrlLoadStateKey, 'finish')
        }
        else {
            const options = { faviconUrl: faviconUrl, url: url, title: title, isHomeUrl: isHomeUrl }
            sidebarView?.webContents.send(ApiBridgeKeys.SidebarUrlLoadStateKey, 'finish', options)
        }
    })
    sidebarContentView.webContents.on('did-fail-load', (e, errorCode, errorDescription, validateURL, isMainFrame) => {
        if (!isMainFrame) {
            return;
        }

        sidebarView?.webContents.send(ApiBridgeKeys.SidebarUrlLoadStateKey, 'fail')

        let loaddingLayer = '<div style="width:100%;height:100%;min-height: inherit;display: flex;justify-content: center;align-items: center;flex-direction: column;">';
        loaddingLayer += '<div style="color:#666666;font-size: 14px;">Loading...</div>'
        loaddingLayer += '</div>'

        let loadErrorLayer = '<div style="width:100%;height:100%;min-height: inherit;display: flex;justify-content: center;align-items: center;flex-direction: column;">';
        loadErrorLayer += '<div style="color:#666666;font-size: 14px;">Load failed,network error.</div>';
        loadErrorLayer += '<div class="reload_button" style="font-size: 16px;margin-top: 10px;padding: 5px 10px;border-radius: 4px;cursor: pointer;"><a href="javascript:" onclick="window.location.reload()">Reload</a></div>';
        loadErrorLayer += '</div>'

        sidebarContentView?.webContents.executeJavaScript(`
          document.title='Load failed';
            document.body.innerHTML = '${loadErrorLayer}';
            document.body.getElementsByClassName('reload_button')[0].onclick=()=>{document.body.innerHTML = '${loaddingLayer}';window.location.reload()}
          `);
    });

    ipcMain.handle(ApiBridgeKeys.CanGoBackKey, async (event: any) => {
        return sidebarContentView?.webContents?.navigationHistory?.canGoBack
    })
    ipcMain.handle(ApiBridgeKeys.CanGoForwardKey, async (event: any) => {
        return sidebarContentView?.webContents?.navigationHistory?.canGoForward
    })
    ipcMain.handle(ApiBridgeKeys.ChnageSidebarUrlKey, async (event: any, url: string) => {
        await loadSidebarUrl(sidebarContentView, url);
    })

    ipcMain.handle(ApiBridgeKeys.GoBackKey, async (event: any) => {
        sidebarContentView?.webContents.navigationHistory.goBack()
    })

    ipcMain.handle(ApiBridgeKeys.GoForwardKey, async (event: any) => {
        sidebarContentView?.webContents.navigationHistory.goForward()
    })

    ipcMain.handle(ApiBridgeKeys.RefreshSidebarUrlKey, async (event: any) => {
        sidebarContentView?.webContents.reload();
    })

    const mainWebContents = getWebContents(contentView ? contentView : mainWindow);
    if (contentView && sidebarView) {
        let entry = "file://" + path.join(__dirname, `index.html`)
        await mainWindow.loadURL(entry)
        // mainWindow.webContents.openDevTools();
    }
    createContextMenu(mainWindow.webContents, true);

    //设置链接打开方式
    setupWindowOpenHandler(mainWebContents);
    protectAppNavigation(mainWebContents);

    // and load the index.html of the app.
    /**@ts-ignore */
    if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
        // mainWindow.loadURL("https://www.baidu.com")
        await mainWebContents.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
        sidebarTopUrl = `${MAIN_WINDOW_VITE_DEV_SERVER_URL}?routeType=sidebar`
        // sidebarView.webContents.openDevTools();
        // Open the DevTools.
        mainWebContents.openDevTools();
    } else {
        // mainWebContents.openDevTools();
        const searchParameters: Record<string, string> = {};
        if (startFilePath) {
            const extension = getExtension(startFilePath, true);
            if (extension && supportFileExtensions.includes(extension)) {
                searchParameters.resourceUrl = startFilePath;
            }
        }
        const origin = typeof loadURL?.origin === "string" ? loadURL.origin : "keepcape://electron.localhost";
        sidebarTopUrl = `${origin}/?routeType=sidebar`;
        if (process.platform !== "win32") {
            if (mainWindow.isMinimized()) {
                mainWindow.restore()
            }
            if (mainWindow.isVisible()) {
                mainWindow.focus()
            } else {
                mainWindow.show()
            }
        }
        await loadURL(mainWebContents, Object.keys(searchParameters).length > 0 ? searchParameters : undefined);
    }
    if (sidebarTopUrl) {
        loadSidebarUrl(sidebarView, sidebarTopUrl);
    }

    apiBridge = new ApiBridge(mainWindow, mainWebContents);
    apiBridge.bind();

    app.on('browser-window-created', (e, win) => {
        // The Drive picker and the Google pages it opens must stay in-window.
        if (claimGoogleDrivePickerWindow(win)) {
            return
        }
        // console.log('win', win);
        const mainBounds = mainWindow.getContentBounds();
        const maxWidth = Math.min(1200, mainBounds.width * 0.7)
        const maxHeight = Math.min(1200, mainBounds.height * 0.7)
        const x = mainBounds.x + (mainBounds.width - maxWidth) / 2;
        const y = mainBounds.y + (mainBounds.height - maxHeight) / 2;
        win.setBounds({ x: x, y: y, width: maxWidth, height: maxHeight })
        setupWindowOpenHandler(win.webContents);
        createContextMenu(win.webContents)
        // win.webContents.openDevTools();
        win.webContents.on('did-start-loading', () => {
            win.title = "loading...";
        })
        win.webContents.on('did-stop-loading', async () => {
            const title = win.webContents.getTitle();
            win.title = title;
        })

        win.webContents.on('did-fail-load', (e, errorCode, errorDescription, validateURL, isMainFrame) => {
            if (!isMainFrame) {
                return;
            }

            let loaddingLayer = '<div style="width:100%;height:100%;min-height: inherit;display: flex;justify-content: center;align-items: center;flex-direction: column;">';
            loaddingLayer += '<div style="color:#666666;font-size: 14px;">Loading...</div>'
            loaddingLayer += '</div>'

            let loadErrorLayer = '<div style="width:100%;height:100%;min-height: inherit;display: flex;justify-content: center;align-items: center;flex-direction: column;">';
            loadErrorLayer += '<div style="color:#666666;font-size: 14px;">Load failed,network error.</div>';
            loadErrorLayer += '<div class="reload_button" style="font-size: 16px;margin-top: 10px;padding: 5px 10px;border-radius: 4px;cursor: pointer;"><a href="javascript:" onclick="window.location.reload()">Reload</a></div>';
            loadErrorLayer += '</div>'

            win.webContents.executeJavaScript(`
          document.title='Load failed';
            document.body.innerHTML = '${loadErrorLayer}';
            document.body.getElementsByClassName('reload_button')[0].onclick=()=>{document.body.innerHTML = '${loaddingLayer}';window.location.reload()}
          `);
        });
    });

    mainWindow.on('close', () => {
        if (linuxResizeReflowTimer !== undefined) {
            clearTimeout(linuxResizeReflowTimer);
            linuxResizeReflowTimer = undefined;
        }
        apiBridge?.unbind();
    })
    checkForUpdates(mainWebContents);
    return { mainWindow, mainWebContents };
};

const onUrlNavigate = (url: string, navigate: boolean) => {
    currentContentUrl = url;
    setBounds(mainWindow);
    const canGoBack = sidebarContentView?.webContents.navigationHistory.canGoBack();
    const canGoForward = sidebarContentView?.webContents.navigationHistory.canGoForward();
    if (navigate) {
        sidebarView?.webContents.send(ApiBridgeKeys.SidebarUrlLoadStateKey, 'loading')
    }
    const isHomeUrl = (url == sidebarTopUrl || url == aboutBlank);
    sidebarView?.webContents.send(ApiBridgeKeys.SidebarUrlChangedKey, url, canGoBack, canGoForward, isHomeUrl)
}

const loadSidebarUrl = async (view: WebContentsView | undefined, sidebarUrl: string) => {
    await view?.webContents?.loadURL(sidebarUrl, { userAgent: configuredUserAgent })
}

const setBounds = (mainWindow: BrowserWindow) => {
    if (!contentView && !sidebarView) {
        return;
    }
    const { width, height } = mainWindow.getContentBounds();
    if (contentView && sidebarView && sidebarContentView) {
        const sidebarWidth = sidebarVisible ? (sidebarWidthPercentage ?? 0) * width : 0;
        const dividerWidth = sidebarVisible ? 3 : 0;
        contentView.setBounds({ x: 0, y: 0, width: width - sidebarWidth - dividerWidth, height: height });
        sidebarView.setBounds({ x: width - sidebarWidth, y: 0, width: sidebarWidth, height: height });
        if (!currentContentUrl || currentContentUrl == sidebarTopUrl || currentContentUrl == aboutBlank) {
            sidebarContentView.setBounds({ x: width - sidebarWidth, y: height, width: sidebarWidth, height: 0 });
        }
        else {
            sidebarContentView.setBounds({ x: width - sidebarWidth, y: 40, width: sidebarWidth, height: height - 40 });
        }
    }
    else {
        if (contentView) {
            contentView.setBounds({ x: 0, y: 0, width: width, height: height });
        }
    }
}

const getWebContents = (w: BrowserWindow | WebContentsView) => {
    return w.webContents;
}

const resetLinuxWindowLayout = () => {
    if (process.platform === 'linux' || process.platform === 'freebsd') {
        setBounds(mainWindow);
    }
}

const protectAppNavigation = (contents: WebContents) => {
    const devServerUrl = typeof MAIN_WINDOW_VITE_DEV_SERVER_URL === 'string' ? MAIN_WINDOW_VITE_DEV_SERVER_URL : ''
    const guard = (details: { preventDefault: () => void; url: string; isMainFrame: boolean }) => {
        if (!details.isMainFrame || isAppDocumentUrl(details.url, devServerUrl)) {
            return
        }
        details.preventDefault()
    }
    contents.on('will-navigate', guard)
    contents.on('will-redirect', guard)
}

const setupWindowOpenHandler = (webContents: WebContents) => {
    webContents.setWindowOpenHandler((details) => {
        const url = details.url.toLowerCase();
        if (url.startsWith("http://") || url.startsWith("https://") || url.startsWith("mailto:")) {
            shell.openExternal(details.url);
            return { action: "deny" };
        }
        return {
            action: 'allow',
            overrideBrowserWindowOptions: {//允许自定义创建的窗口参数
                webPreferences: {
                    nodeIntegration: false,
                    contextIsolation: true,
                    // webviewTag: true,
                    // webSecurity: false,      
                    backgroundThrottling: false,
                    preload: path.join(__dirname, '../preload/preload.js')
                },
            }
        }
    })
}

export const createWebContentsView = () => {
    const contentView = new WebContentsView({
        webPreferences: {
            nodeIntegration: false,
            // contextIsolation:false,
            // webviewTag: true,
            webSecurity: false,
            backgroundThrottling: false,
            preload: path.join(__dirname, '../preload/preload.js')
        },
    });
    return contentView;
}

/**
 * 创建右键菜单
 * @param webContents 
 */
const createContextMenu = (webContents: WebContents, onlyEditableElement?: boolean) => {

    webContents.on('context-menu', (_event, params) => {
        // 书架等区域使用页面自定义右键菜单；仅可编辑元素弹出系统复制菜单，避免叠层
        if (onlyEditableElement && !params.isEditable) {
            return;
        }
        const menu = Menu.buildFromTemplate([
            { role: 'copy' },
            { role: 'cut', enabled: params.isEditable },
            { role: 'paste', enabled: params.isEditable },
            { role: 'selectAll' }
        ])
        menu.popup()
    })
}

/**
 * 获取文件后缀名
 * @param url 
 * @param toLowerCase 是否转换为小写 
 * @returns 
 */
export const getExtension = (url: string, toLowerCase?: boolean) => {
    if (!url)
        return null;
    const lastDotPosition = url.lastIndexOf(".");
    if (lastDotPosition < 0) {
        return null;
    }
    let extension = url.substring(lastDotPosition);
    if (extension.lastIndexOf("?") > 0) {
        extension = extension.substring(0, extension.lastIndexOf("?"));
    }
    if (extension.lastIndexOf("#") > 0) {
        extension = extension.substring(0, extension.lastIndexOf("#"));
    }
    if (toLowerCase) {
        return extension.toLowerCase();
    }
    return extension;
}