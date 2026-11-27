export class ApiBridgeKeys {
    static readonly OpenFileKey = "dialog:openFile"
    static readonly OpenDirectoryKey = "dialog:openDirectory"
    static readonly ReadFileKey = "fs:readFile"
    static readonly RenameKey = "fs:rename"
    static readonly SaveFileKey = "fs:saveFile"
    static readonly ReadFileChunkKey = "fs:readFileChunk"
    static readonly GetFilesKey = "fs:getFiles"
    static readonly GetFileCountKey = "fs:getFileCount"
    static readonly CheckContainFilesKey = "fs:checkContainFiles"
    static readonly GetDirectoriesKey = "fs:getDirectories"
    static readonly GetCacheDirectoryKey = "fs:getCacheDirectory"
    static readonly GetLibraryDirectoryKey = "fs:getLibraryDirectory"
    static readonly GetMkDirKey = "fs:getMkDir"
    static readonly GetRmDirKey = "fs:getRmDir"
    static readonly DeleteFileKey = "fs:deleteFile"
    static readonly GetDirectorySizeKey = "fs:getDirectorySize"
    static readonly GetFileLengthKey = "fs:getFileLength"
    static readonly ExistsFileKey = "fs:exists"
    static readonly DirectoryExistsKey = "fs:isDirectoryExists"
    static readonly MaximizeWindowKey = "appWindow:maximize"
    static readonly MinimizeWindowKey = "appWindow:minimize"
    static readonly CloseWindowKey = "appWindow:close"
    static readonly WindowIsMaximizedKey = "appWindow:queryMaximized"
    static readonly QueryCaptionSideKey = "appWindow:queryCaptionSide"
    static readonly ToggleWindowMaximizeKey = "appWindow:toggleMaximized"
    static readonly UnmaximizeWindowKey = "appWindow:restore"
    static readonly WindowResizedKey = "appWindow:boundsChanged"
    static readonly HttpGetKey = "http:get"
    static readonly HttpGetRangeKey = "http:getRange"
    static readonly HttpPostKey = "http:post"
    static readonly HttpGetConfigKey = "http:getConfig"
    static readonly HttpAbortKey = "http:abort"
    static readonly CanMakePaymentsKey = "payment:canMakePayments"
    static readonly PurchaseProductKey = "payment:purchaseProduct"
    static readonly GetStoreProductsKey = "payment:getProducts"

    /**苹果恢复购买 */
    static readonly RestoreCompletedTransactionsKey = "payment:restoreCompletedTransactions";

    /**主进程通知渲染进程校验苹果票据 */
    static readonly VerifyReceiptKey = "verifyReceipt";

    /**渲染进程回传票据校验结果，主进程据此结束交易 */
    static readonly VerifyReceiptResultKey = "verifyReceiptResult";

    /**苹果内购失败或用户取消 */
    static readonly PurchaseFailedKey = "payment:purchaseFailed";

    static readonly EnterFullscreenKey = "window:enterfullscreen"
    static readonly ExitFullscreenKey = "window:exitfullscreen"
    static readonly IsFullscreenKey = "window:isfullscreen"

    static readonly GetOSUUIDKey = "os:uuid"
    static readonly GetOSInfoKey = "os:info"

    static readonly PathSepKey = "path.sep"
    static readonly OpenExternalKey = "openExternal"

    static readonly SetZoomFactorKey = "setZoomFactor"
    static readonly getZoomFactorKey = "getZoomFactor"

    static readonly ContextMenuKey = "context-menu";

    /**应用程序更新包已经下载完毕 */
    static readonly UpdatePackageDownloadedKey = "update-downloaded";

    /**用户允许后，触发安装流程 */
    static readonly InstallUpdatePackageKey = "installUpdatePackage";

    //------------侧边栏开始----------------
    /**更改侧边栏显示状态*/
    static readonly ChangeSidebarVisibleKey = "changeSidebarVisible";

    /**侧边栏显示状态改变回调 */
    static readonly SidebarVisibleChangedKey = "sidebarVisibleChanged";

    /**停止侧边栏网址加载 */
    static readonly StopLoadSidebarUrlKey = "stopLoadSidebarUrl";

    /**侧边栏宽度变化回调 */
    static readonly SidebarWidthChangeKey = "sidebarWidthChange";
    /**初始化侧边栏宽度 */
    static readonly InitializeSidebarWidthKey = "initializeSidebarWidth";
    /**侧边栏网址变化回调 */
    static readonly SidebarUrlChangedKey = "sidebar-url-changed";
    /**侧边栏网址变化回调 (此值不能变，electron的index.html在使用) */
    static readonly GetSidebarWidthKey = "get-sidebar-width";
    /**检测侧边栏是否可后退 */
    static readonly CanGoBackKey = "canGoBackKey";
    static readonly GoBackKey = "goBack";
    /**检测侧边栏是否可前进 */
    static readonly CanGoForwardKey = "canGoForward";
    static readonly GoForwardKey = "goForward";

    static readonly GoHomeKey = "goHome";

    /**更改侧边栏网址 */
    static readonly ChnageSidebarUrlKey = "chnageSidebarUrl";
    /**刷新侧边栏网址 */
    static readonly RefreshSidebarUrlKey = "refreshSidebarUrl";
    static readonly SidebarUrlLoadStateKey = "sidebarUrlLoadState";

    //------------侧边栏结束----------------

    static readonly ShowItemInFolderKey = "showItemInFolder";
    static readonly SaveExternalFileKey = "fs:saveExternalFile";
    static readonly OpenPathKey = "shell:openPath";

    /**设置 User-Agent，用于 WebSocket 和侧边栏请求（由渲染进程通过服务器配置传入） */
    static readonly SetUserAgentKey = "setUserAgent";

    /**在 Linux 上切换窗口最大化状态(修复linux不触发maximize事件) */
    static readonly LinuxToggleMaximizeKey = "linux:toggleMaximize";

    /** Open the hosted Google Drive picker in its own window. */
    static readonly PickGoogleDriveKey = "googleDrive:pick";
}