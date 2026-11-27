import { BrowserWindow, ipcMain, app, dialog, shell, WebContents, ipcRenderer } from "electron";
import os from 'os'
import { NodeHttpClient } from "./NodeHttpClient";
import { NodeApplePay } from "./NodeApplePay";
import { ApiBridgeKeys } from "./ApiBridgeKeys";
import fs, { stat } from 'fs/promises'
import path from 'path'
import { appWindowChannels } from '@/window/appWindowChannels'
import { getMachineId } from './getMachineId'
import { openGoogleDrivePickerWindow } from './GoogleDrivePickerWindow'
import { captionSideOf } from './trafficLights'

export class ApiBridge {
    private readonly nodeHttpClient: NodeHttpClient;
    private readonly payment: NodeApplePay;
    constructor(public readonly mainWindow: BrowserWindow, public readonly webContents: WebContents) {
        this.mainWindow = mainWindow;
        this.nodeHttpClient = new NodeHttpClient(webContents);
        this.payment = new NodeApplePay(webContents);
    }

    bind() {
        this.mainWindow.on("resize", this.onResize)
        this.mainWindow.on("maximize", this.onResize)
        this.mainWindow.on("unmaximize", this.onResize)
        this.mainWindow.on("enter-full-screen", this.onResize)
        this.mainWindow.on("leave-full-screen", this.onResize)
        ipcMain.handle(ApiBridgeKeys.OpenFileKey, this.openFile);
        ipcMain.handle(ApiBridgeKeys.OpenDirectoryKey, this.openDirectory);
        ipcMain.handle(ApiBridgeKeys.ReadFileKey, this.readFile);
        ipcMain.handle(ApiBridgeKeys.SaveFileKey, this.saveFile);
        ipcMain.handle(ApiBridgeKeys.RenameKey, this.rename);
        ipcMain.handle(ApiBridgeKeys.ReadFileChunkKey, this.readFileChunk);
        ipcMain.handle(ApiBridgeKeys.GetFileLengthKey, this.getFileLength);
        ipcMain.handle(ApiBridgeKeys.GetDirectorySizeKey, this.getDirectorySize);
        ipcMain.handle(ApiBridgeKeys.ExistsFileKey, this.existFile);
        ipcMain.handle(ApiBridgeKeys.GetFilesKey, this.getFiles);
        ipcMain.handle(ApiBridgeKeys.GetDirectoriesKey, this.getDirectories);
        ipcMain.handle(ApiBridgeKeys.GetCacheDirectoryKey, this.getCacheDirectory);
        ipcMain.handle(ApiBridgeKeys.GetLibraryDirectoryKey, this.getLibraryDirectory);
        ipcMain.handle(ApiBridgeKeys.GetMkDirKey, this.mkDir);
        ipcMain.handle(ApiBridgeKeys.GetRmDirKey, this.rmDir);
        ipcMain.handle(ApiBridgeKeys.DeleteFileKey, this.deleteFile);
        ipcMain.handle(ApiBridgeKeys.GetFileCountKey, this.getFileCount);
        ipcMain.handle(ApiBridgeKeys.MaximizeWindowKey, this.maximize);
        ipcMain.handle(ApiBridgeKeys.MinimizeWindowKey, this.minimize);
        ipcMain.handle(ApiBridgeKeys.CloseWindowKey, this.close);
        ipcMain.handle(ApiBridgeKeys.UnmaximizeWindowKey, this.unmaximize);
        ipcMain.handle(ApiBridgeKeys.WindowIsMaximizedKey, this.isMaximized)
        ipcMain.handle(ApiBridgeKeys.QueryCaptionSideKey, () => captionSideOf(this.mainWindow))
        ipcMain.handle(ApiBridgeKeys.ToggleWindowMaximizeKey, this.toggleMaximize)
        ipcMain.handle(ApiBridgeKeys.HttpGetKey, this.httpGet);
        ipcMain.handle(ApiBridgeKeys.HttpGetRangeKey, this.httpGetRange);
        ipcMain.handle(ApiBridgeKeys.HttpPostKey, this.httpPost);
        ipcMain.handle(ApiBridgeKeys.HttpGetConfigKey, this.httpGetConfig);
        ipcMain.handle(ApiBridgeKeys.HttpAbortKey, this.httpAbort)
        ipcMain.handle(ApiBridgeKeys.CanMakePaymentsKey, this.canMakePayments);
        ipcMain.handle(ApiBridgeKeys.PurchaseProductKey, this.purchaseProduct);
        ipcMain.handle(ApiBridgeKeys.GetStoreProductsKey, this.getStoreProducts);
        ipcMain.handle(ApiBridgeKeys.RestoreCompletedTransactionsKey, this.restoreCompletedTransactions);
        ipcMain.handle(ApiBridgeKeys.EnterFullscreenKey, this.enterFullscreen);
        ipcMain.handle(ApiBridgeKeys.ExitFullscreenKey, this.exitFullscreen);
        ipcMain.handle(ApiBridgeKeys.IsFullscreenKey, this.isFullscreen);
        ipcMain.handle(ApiBridgeKeys.GetOSUUIDKey, this.getUUID);
        ipcMain.handle(ApiBridgeKeys.DirectoryExistsKey, this.isDirectoryExists);
        ipcMain.handle(ApiBridgeKeys.GetOSInfoKey, this.getOsInfo);
        ipcMain.handle(ApiBridgeKeys.PathSepKey, this.getPathSep);
        ipcMain.handle(ApiBridgeKeys.CheckContainFilesKey, this.checkContainFiles);
        ipcMain.handle(ApiBridgeKeys.OpenExternalKey, this.openExternal);
        ipcMain.handle(ApiBridgeKeys.SetZoomFactorKey, this.setZoomFactor);
        ipcMain.handle(ApiBridgeKeys.getZoomFactorKey, this.getZoomFactor);
        ipcMain.handle(ApiBridgeKeys.ShowItemInFolderKey, (event: any, path: string) => {
            shell.showItemInFolder(path)
        })
        ipcMain.handle(ApiBridgeKeys.SaveExternalFileKey, this.saveExternalFile)
        ipcMain.handle(ApiBridgeKeys.OpenPathKey, this.openPath)
        ipcMain.handle(ApiBridgeKeys.PickGoogleDriveKey, this.pickGoogleDrive)
    }

    unbind() {
        this.mainWindow.off("resize", this.onResize)
        this.mainWindow.off("maximize", this.onResize)
        this.mainWindow.off("unmaximize", this.onResize)
        this.mainWindow.off("enter-full-screen", this.onResize)
        this.mainWindow.off("leave-full-screen", this.onResize)
        ipcMain.removeHandler(ApiBridgeKeys.OpenFileKey);
        ipcMain.removeHandler(ApiBridgeKeys.OpenDirectoryKey);
        ipcMain.removeHandler(ApiBridgeKeys.ReadFileKey);
        ipcMain.removeHandler(ApiBridgeKeys.SaveFileKey);
        ipcMain.removeHandler(ApiBridgeKeys.RenameKey);
        ipcMain.removeHandler(ApiBridgeKeys.ReadFileChunkKey);
        ipcMain.removeHandler(ApiBridgeKeys.GetFilesKey);
        ipcMain.removeHandler(ApiBridgeKeys.GetDirectoriesKey);
        ipcMain.removeHandler(ApiBridgeKeys.GetCacheDirectoryKey);
        ipcMain.removeHandler(ApiBridgeKeys.GetLibraryDirectoryKey);
        ipcMain.removeHandler(ApiBridgeKeys.GetMkDirKey);
        ipcMain.removeHandler(ApiBridgeKeys.GetRmDirKey);
        ipcMain.removeHandler(ApiBridgeKeys.DeleteFileKey);
        ipcMain.removeHandler(ApiBridgeKeys.GetDirectorySizeKey);
        ipcMain.removeHandler(ApiBridgeKeys.GetFileCountKey);
        ipcMain.removeHandler(ApiBridgeKeys.GetFileLengthKey);
        ipcMain.removeHandler(ApiBridgeKeys.ExistsFileKey);
        ipcMain.removeHandler(ApiBridgeKeys.MaximizeWindowKey);
        ipcMain.removeHandler(ApiBridgeKeys.MinimizeWindowKey)
        ipcMain.removeHandler(ApiBridgeKeys.CloseWindowKey);
        ipcMain.removeHandler(ApiBridgeKeys.UnmaximizeWindowKey);
        ipcMain.removeHandler(ApiBridgeKeys.WindowIsMaximizedKey)
        ipcMain.removeHandler(ApiBridgeKeys.QueryCaptionSideKey)
        ipcMain.removeHandler(ApiBridgeKeys.ToggleWindowMaximizeKey)
        ipcMain.removeHandler(ApiBridgeKeys.HttpGetKey);
        ipcMain.removeHandler(ApiBridgeKeys.HttpGetRangeKey);
        ipcMain.removeHandler(ApiBridgeKeys.HttpPostKey)
        ipcMain.removeHandler(ApiBridgeKeys.HttpGetConfigKey)
        ipcMain.removeHandler(ApiBridgeKeys.HttpAbortKey)
        ipcMain.removeHandler(ApiBridgeKeys.CanMakePaymentsKey)
        ipcMain.removeHandler(ApiBridgeKeys.PurchaseProductKey)
        ipcMain.removeHandler(ApiBridgeKeys.GetStoreProductsKey)
        ipcMain.removeHandler(ApiBridgeKeys.RestoreCompletedTransactionsKey);
        ipcMain.removeHandler(ApiBridgeKeys.EnterFullscreenKey);
        ipcMain.removeHandler(ApiBridgeKeys.ExitFullscreenKey);
        ipcMain.removeHandler(ApiBridgeKeys.IsFullscreenKey);
        ipcMain.removeHandler(ApiBridgeKeys.GetOSUUIDKey);
        ipcMain.removeHandler(ApiBridgeKeys.DirectoryExistsKey);
        ipcMain.removeHandler(ApiBridgeKeys.GetOSInfoKey);
        ipcMain.removeHandler(ApiBridgeKeys.PathSepKey);
        ipcMain.removeHandler(ApiBridgeKeys.CheckContainFilesKey);
        ipcMain.removeHandler(ApiBridgeKeys.OpenExternalKey);
        ipcMain.removeHandler(ApiBridgeKeys.SaveExternalFileKey);
        ipcMain.removeHandler(ApiBridgeKeys.OpenPathKey);
        ipcMain.removeHandler(ApiBridgeKeys.SetZoomFactorKey);
        ipcMain.removeHandler(ApiBridgeKeys.getZoomFactorKey);
        ipcMain.removeHandler(ApiBridgeKeys.PickGoogleDriveKey);
    }

    private pickGoogleDrive = (_event: unknown, url: string, state: string) => {
        return openGoogleDrivePickerWindow(this.mainWindow, url, state)
    }

    private openExternal = async (event: any, url: string) => {
        return shell.openExternal(url)
    }

    private isImageName = (fileName: string) => {
        const extension = path.extname(fileName).toLowerCase()
        return ['.jpg', '.jpeg', '.png', '.gif', '.bmp', '.webp'].includes(extension)
    }

    private numberedFileName = (fileName: string, index: number) => {
        const extension = path.extname(fileName)
        const stem = extension ? fileName.slice(0, -extension.length) : fileName
        return `${stem} (${index})${extension}`
    }

    private uniqueFilePath = async (directory: string, fileName: string) => {
        await fs.mkdir(directory, { recursive: true })
        const first = path.join(directory, fileName)
        try {
            await fs.access(first)
        } catch {
            return first
        }
        for (let index = 2; index < 1000; index += 1) {
            const candidate = path.join(directory, this.numberedFileName(fileName, index))
            try {
                await fs.access(candidate)
            } catch {
                return candidate
            }
        }
        throw new Error('Could not save')
    }

    private saveExternalFile = async (_event: unknown, options: { fileName: string; data: ArrayBuffer; chooseLocation?: boolean }) => {
        const fileName = path.basename(options.fileName || 'export')
        const bytes = Buffer.from(options.data)
        if (options.chooseLocation) {
            const result = await dialog.showSaveDialog(this.mainWindow, {
                defaultPath: fileName,
            })
            if (result.canceled || !result.filePath) {
                return ''
            }
            await fs.mkdir(path.dirname(result.filePath), { recursive: true })
            await fs.writeFile(result.filePath, bytes)
            return result.filePath
        }
        if (this.isImageName(fileName)) {
            if (process.mas) {
                const result = await dialog.showSaveDialog(this.mainWindow, {
                    defaultPath: path.join(app.getPath('pictures'), 'Keepcape', fileName),
                })
                if (result.canceled || !result.filePath) {
                    return ''
                }
                await fs.mkdir(path.dirname(result.filePath), { recursive: true })
                await fs.writeFile(result.filePath, bytes)
                return result.filePath
            }
            const target = await this.uniqueFilePath(path.join(app.getPath('pictures'), 'Keepcape'), fileName)
            await fs.writeFile(target, bytes)
            return target
        }
        const target = await this.uniqueFilePath(path.join(app.getPath('userData'), 'exports'), fileName)
        await fs.writeFile(target, bytes)
        return target
    }

    private openPath = async (_event: unknown, filePath: string) => {
        const error = await shell.openPath(filePath)
        if (error) {
            throw new Error(error)
        }
    }

    private setZoomFactor = async (event: any, factor: number) => {
        this.mainWindow.webContents.setZoomFactor(factor)
        // webFrame.setZoomFactor(factor);
    }

    private getZoomFactor = async (event: any) => {
        return this.mainWindow.webContents.getZoomFactor()
        // return webFrame.getZoomFactor();
    }

    private getOsInfo = async () => {
        const arch = os.machine()
        let platform = os.platform().toString();
        if (os.platform() == 'win32') {
            platform = "windows";
        }
        else if (os.platform() == 'darwin') {
            platform = "macos";
        }
        return { platform, version: os.release(), arch }
    }

    private getUUID = async () => {
        return (await getMachineId())?.replaceAll("-", "")?.trim();
    }

    private purchaseProduct = async (event: any, productId: string, options: { quantity: number, userId: string }) => {
        return await this.payment.purchaseProduct(productId, options);
    }
    private getStoreProducts = async (_event: unknown, productIds: string[]) => {
        return await this.payment.getProducts(Array.isArray(productIds) ? productIds : []);
    }

    private canMakePayments = async () => {
        return await this.payment.canMakePayments();
    }
    private restoreCompletedTransactions = async (event: any) => {
        return await this.payment.restoreCompletedTransactions();
    }
    private httpAbort = async (event: any, url: any) => {
        return await this.nodeHttpClient.abort(url);
    }

    private httpGetConfig = async (event: any, urls: any, defaultValue: any, responseType: any) => {
        return await this.nodeHttpClient.getConfig(urls, defaultValue, responseType);
    }

    private httpPost = async (event: any, url: any, data: any, options: any) => {
        return await this.nodeHttpClient.post(url, data, options);
    }

    private httpGet = async (event: any, url: any, options: any) => {
        return await this.nodeHttpClient.get(url, options);
    }

    private httpGetRange = async (event: any, url: any, range: any, options: any) => {
        return await this.nodeHttpClient.getRange(url, range, options);
    }

    private toggleMaximize = async () => {
        if (this.mainWindow.isMaximized() || this.mainWindow.isFullScreen()) {
            this.mainWindow.unmaximize();
        }
        else {
            this.mainWindow.maximize();
        }
        if (process.platform === 'linux' || process.platform === 'freebsd') {
            ipcRenderer.send(ApiBridgeKeys.LinuxToggleMaximizeKey)
        }
    }

    private isMaximized = async () => {
        return this.mainWindow.isMaximized() || this.mainWindow.isFullScreen();
    }

    private close = async () => {
        this.mainWindow.close();
    }
    private minimize = async () => {
        this.mainWindow.minimize();
    }

    private maximize = async () => {
        this.mainWindow.maximize();
        if (process.platform === 'linux' || process.platform === 'freebsd') {


        }
    }

    private unmaximize = async () => {
        this.mainWindow.unmaximize();
    }

    private enterFullscreen = async () => {
        this.mainWindow.setFullScreen(true);
    }

    private exitFullscreen = async () => {
        this.mainWindow.setFullScreen(false);
    }

    private isFullscreen = async () => {
        return (this.mainWindow as any)[ApiBridgeKeys.IsFullscreenKey] == "true" ? true : false;
    }

    private existFile = async (event: any, options: { filePath: string, bookmark: any }) => {
        // return fs.existsSync(args);
        let stopAccessingSecurityScopedResource: Function | undefined;
        try {
            if (options?.bookmark) {
                stopAccessingSecurityScopedResource = app.startAccessingSecurityScopedResource(options?.bookmark)
            }
            const stat = await fs.stat(options.filePath)
            // return stat.size > 0;
            return stat.isFile();
        }
        catch (e) {
            return false;
        }
        finally {
            if (stopAccessingSecurityScopedResource) {
                stopAccessingSecurityScopedResource();
                stopAccessingSecurityScopedResource = undefined;
            }
        }
        // return await fs.access(args, fs.constants.F_OK);

        // //使用异步
        // return new Promise<boolean>((resolve, reject) => {
        //     fs.access(args, constants.F_OK, (err: any) => {
        //         if (err) {
        //             resolve(false)
        //         }
        //         else {
        //             resolve(true)
        //         }
        //     });
        // })
    }

    private getFileLength = async (event: any, options: { filePath: string, bookmark: any }) => {
        // const stat = fs.statSync(args);
        // return stat.size;
        let stopAccessingSecurityScopedResource: Function | undefined;
        try {
            if (options?.bookmark) {
                stopAccessingSecurityScopedResource = app.startAccessingSecurityScopedResource(options?.bookmark)
            }
            const stat = await fs.stat(options.filePath)
            return stat.size;
        }
        catch (e) {
            return 0;
        }
        finally {
            if (stopAccessingSecurityScopedResource) {
                stopAccessingSecurityScopedResource();
                stopAccessingSecurityScopedResource = undefined;
            }
        }

        // //使用异步
        // return new Promise<number>((resolve, reject) => {
        //     fs.stat(args, (err: any, stat: any) => {
        //         if (err) {
        //             reject();
        //         }
        //         else {
        //             resolve(stat.size)
        //         }
        //     })
        // })
    }

    private readFile = async (event: any, options: { filePath: string, bookmark: any }) => {
        // return fs.readFileSync(args)
        let stopAccessingSecurityScopedResource: Function | undefined;
        let handle: fs.FileHandle | undefined;
        try {
            if (options?.bookmark) {
                stopAccessingSecurityScopedResource = app.startAccessingSecurityScopedResource(options?.bookmark)
            }
            // console.log('node start read file',new Date().getTime())
            // console.time('readFile')
            // // const fileLength = await this.getFileLength(event, options);
            // const segmentSize = 5 * 1024 * 1024;
            // handle = await fs.open(options.filePath)
            // const buffer = Buffer.alloc(segmentSize);
            // let data: Buffer<ArrayBuffer> = Buffer.from([]);
            // while (true) {
            //     const result = await handle.read(buffer, 0, segmentSize);
            //     // console.log('readFile result', result)
            //     if (result.bytesRead == 0) {
            //         break;
            //     }
            //     if (result.bytesRead < segmentSize) {
            //         data = Buffer.concat([data, result.buffer.subarray(0, result.bytesRead)]);
            //         break;
            //     }
            //     else {
            //         data = Buffer.concat([data, result.buffer]);
            //     }
            //     // await new Promise((resolve) => {
            //     //     setTimeout(resolve, 0);
            //     // });
            // }
            // // console.log('total', data)
            // console.timeEnd('readFile')
            // console.log('node end read file',new Date().getTime())
            // return data

            // console.log('node start read file', new Date().getTime())
            // console.time('readFile')
            //使用异步读取
            const data = await fs.readFile(options.filePath)
            // console.timeEnd('readFile')
            // console.log('node end read file', new Date().getTime())
            return data;

        } finally {
            if (stopAccessingSecurityScopedResource) {
                stopAccessingSecurityScopedResource();
                stopAccessingSecurityScopedResource = undefined;
            }
            if (handle) {
                await handle.close();
            }
        }
    }
    private saveFile = async (event: any, options: { filePath: string, bookmark: any, data: any, position?: number }) => {
        let stopAccessingSecurityScopedResource: Function | undefined;
        try {
            if (options?.bookmark) {
                stopAccessingSecurityScopedResource = app.startAccessingSecurityScopedResource(options?.bookmark)
            }
            console.log('saveFile', options.filePath)
            const dir = path.dirname(options.filePath);
            const dirInfo = await stat(dir).catch(() => { return null });
            if (!dirInfo || !dirInfo.isDirectory()) {
                await fs.mkdir(dir, { recursive: true });
            }
            const buffer = Buffer.from(options.data)
            if (typeof options.position === 'number') {
                const handle = await fs.open(options.filePath, 'r+').catch(async () => fs.open(options.filePath, 'w+'))
                try {
                    await handle.write(buffer, 0, buffer.length, options.position)
                } finally {
                    await handle.close()
                }
            } else {
                await fs.writeFile(options.filePath, buffer);
            }
            return options.filePath;
        }
        catch (e) {
            if (typeof options?.position === 'number') {
                throw e
            }
            return options.filePath;
        }
        finally {
            if (stopAccessingSecurityScopedResource) {
                stopAccessingSecurityScopedResource();
                stopAccessingSecurityScopedResource = undefined;
            }
        }
    }

    private rename = async (event: any, options: { from: string, to: string, bookmark: any }) => {

        let stopAccessingSecurityScopedResource: Function | undefined;
        try {
            if (options?.bookmark) {
                stopAccessingSecurityScopedResource = app.startAccessingSecurityScopedResource(options?.bookmark)
            }
            if (typeof options.from === "string" && typeof options.to === "string") {
                await fs.rename(options.from, options.to);
                return true;
            }
        }
        catch (e) {
            return false;
        }
        finally {
            if (stopAccessingSecurityScopedResource) {
                stopAccessingSecurityScopedResource();
                stopAccessingSecurityScopedResource = undefined;
            }
        }
    }

    private readFileChunk = async (event: any, options: { filePath: string, bookmark: any, offset: number, fileLength: number }) => {
        // return fs.readFileSync(args)
        let stopAccessingSecurityScopedResource: Function | undefined;
        let handle: fs.FileHandle | undefined;
        try {
            if (options?.bookmark) {
                stopAccessingSecurityScopedResource = app.startAccessingSecurityScopedResource(options?.bookmark)
            }
            // console.log('node start read file', new Date().getTime())
            // console.time('readFile')
            const segmentSize = options.fileLength;
            handle = await fs.open(options.filePath)
            const buffer = Buffer.alloc(segmentSize);
            const result = await handle.read(buffer, 0, segmentSize, options.offset);
            // console.timeEnd('readFile')
            // console.log('node end read file', new Date().getTime())
            if (result.bytesRead < segmentSize) {
                return result.buffer.subarray(0, result.bytesRead)
            }
            return result.buffer
        } finally {
            if (stopAccessingSecurityScopedResource) {
                stopAccessingSecurityScopedResource();
                stopAccessingSecurityScopedResource = undefined;
            }
            if (handle) {
                await handle.close();
            }
        }
    }

    private openFile = async (event: any, args: any) => {
        return await dialog.showOpenDialog(args)
    }

    private openDirectory = async (event: any, args: any) => {
        return await dialog.showOpenDialog(args)
    }

    private onResize = () => {
        if (!this.webContents.isDestroyed()) {
            this.webContents.send(appWindowChannels.boundsChanged)
        }
    }

    private getFiles = async (event: any, directory: string, extensions: string | string[]): Promise<any[]> => {
        const currentExtensions = typeof extensions === "string" ? extensions?.split(',') : extensions;
        if (typeof directory === "string") {
            const paths = await fs.readdir(directory);
            const filePaths = [];
            for await (const currentPath of paths) {
                const fullPath = path.join(directory, currentPath);
                try {
                    const statInfo = await stat(fullPath);
                    if (statInfo.isFile() && statInfo.size > 0) {
                        const extension = this.getExtension(fullPath, true)
                        if (currentExtensions && currentExtensions.includes(extension)) {
                            filePaths.push(fullPath);
                        }
                    }
                } catch (e) {
                }
                // filePaths.push(path.join(directory, currentPath))
            }
            return filePaths;
        }
        return [];
    }
    private getDirectories = async (event: any, directory: string | FileSystemDirectoryHandle): Promise<any[]> => {
        if (typeof directory === "string") {

            let dir: any;
            try {
                dir = await fs.opendir(directory);
            } catch (e) {
                return []
            }

            const directories = [];
            for await (const dirent of dir) {
                const fullPath = path.join(dirent.parentPath, dirent.name);
                try {
                    const statInfo = await stat(fullPath);
                    if (statInfo.isDirectory()) {
                        directories.push(fullPath);
                    }
                } catch (e) {
                }
                // if (dirent.isDirectory) {
                //     directories.push(path.join(dirent.parentPath, dirent.name))
                // }
            }
            return directories;
        }
        return [];
    }

    private getDirectorySize = async (event: any, options: { filePath: string, bookmark: any }): Promise<number> => {
        if (typeof options.filePath === "string") {
            const paths = await fs.readdir(options.filePath).catch(() => { return [] });
            let totalSize = 0;
            for await (const currentPath of paths) {
                const fullPath = path.join(options.filePath, currentPath);
                try {
                    const statInfo = await stat(fullPath);
                    if (statInfo.isFile() && statInfo.size > 0) {
                        totalSize += statInfo.size;
                    } else if (statInfo.isDirectory()) {
                        totalSize += await this.getDirectorySize(event, { filePath: fullPath, bookmark: options.bookmark });
                    }
                } catch (e) {
                }
            }
            return totalSize;
        }
        return 0;
    }

    private ensurePrivateDirectory = async (event: any, fullPath: string) => {
        try {
            const statInfo = await stat(fullPath).catch(() => { return null });
            if (!statInfo || !statInfo.isDirectory()) {
                await this.mkDir(event, { filePath: fullPath, bookmark: undefined })
            }
        } catch (e) {
        }
        return fullPath + path.sep;
    }

    private getCacheDirectory = async (event: any) => {
        return this.ensurePrivateDirectory(event, path.join(app.getPath('userData'), 'keepcape', 'cache'));
    }

    private getLibraryDirectory = async (event: any) => {
        return this.ensurePrivateDirectory(event, path.join(app.getPath('userData'), 'keepcape', 'books'));
    }

    private mkDir = async (event: any, options: { filePath: string, bookmark: any }) => {
        await fs.mkdir(options.filePath, { recursive: true });
    }

    private rmDir = async (event: any, options: { filePath: string, bookmark: any }) => {
        await fs.rm(options.filePath, { recursive: true });
    }

    private deleteFile = async (event: any, options: { filePath: string, bookmark: any }) => {
        let stopAccessingSecurityScopedResource: Function | undefined;
        try {
            if (options?.bookmark) {
                stopAccessingSecurityScopedResource = app.startAccessingSecurityScopedResource(options?.bookmark)
            }
            await fs.unlink(options.filePath);
        }
        catch (e) {
            // ignore missing files
        }
        finally {
            if (stopAccessingSecurityScopedResource) {
                stopAccessingSecurityScopedResource();
                stopAccessingSecurityScopedResource = undefined;
            }
        }
    }

    private getFileCount = async (event: any, directory: FileSystemDirectoryHandle | string, includeSubfolders: boolean, extensions: string) => {
        let total = 0
        if (typeof directory == 'string') {
            const currentExtensions = typeof extensions === "string" ? extensions?.split(',') : extensions;
            let currentCount = 0;
            this.webContents.send("countingFiles", { root: directory, directory, currentCount: currentCount })
            const childFiles = await this.getFiles(event, directory, currentExtensions)
            for (let index = 0; index < childFiles.length; index++) {
                const filePath = childFiles[index];
                const extension = this.getExtension(filePath, true)
                if (extensions && extensions.includes(extension)) {
                    currentCount++
                }
            }
            total += currentCount;
            this.webContents.send("countingFiles", { root: directory, directory, currentCount: currentCount })
            if (includeSubfolders) {
                const childDirectories = await this.getDirectories(event, directory)
                // for (let index = 0; index < childDirectories.length; index++) {
                //     const dirPath = childDirectories[index]
                //     total += await this.getSubFoldersFileCount(directory, dirPath, includeSubfolders, currentExtensions)
                // }
                const promises = childDirectories.map(async (dirPath): Promise<number> => {
                    return await this.getSubFoldersFileCount(directory, dirPath, includeSubfolders, currentExtensions)
                });
                total += await Promise.all(promises).then((results) => {
                    return results.reduce((sum, result) => sum + result, 0);
                });
            }
        }
        return total
    }

    private getSubFoldersFileCount = async (root: any, directory: string, includeSubfolders: boolean, extensions: string[]) => {
        let total = 0
        if (typeof directory == 'string') {
            let currentCount = 0;
            this.webContents.send("countingFiles", { root, directory, currentCount: 0 })
            const childFiles = await this.getFiles(null, directory, extensions)
            for (let index = 0; index < childFiles.length; index++) {
                const filePath = childFiles[index];
                const extension = this.getExtension(filePath, true)
                if (extensions && extensions.includes(extension)) {
                    currentCount++
                }
            }
            total += currentCount;
            this.webContents.send("countingFiles", { root, directory, currentCount: currentCount })
            if (includeSubfolders) {
                const childDirectories = await this.getDirectories(null, directory)
                // for (let index = 0; index < childDirectories.length; index++) {
                //     const dirPath = childDirectories[index]
                //     total += await this.getSubFoldersFileCount(root, dirPath, includeSubfolders, extensions)
                // }

                const promises = childDirectories.map(async (dirPath): Promise<number> => {
                    return await this.getSubFoldersFileCount(root, dirPath, includeSubfolders, extensions)
                });
                total += await Promise.all(promises).then((results) => {
                    return results.reduce((sum, result) => sum + result, 0);
                });
            }
        }
        return total
    }

    /**
    * 获取文件夹及子文件夹是否包含支持的文件
    */
    private checkContainFiles = async (event: any, directory: FileSystemDirectoryHandle | string, extensions: string): Promise<boolean> => {
        if (typeof directory == 'string') {
            const currentExtensions = typeof extensions === "string" ? extensions?.split(',') : extensions;
            const childFiles = await this.getFiles(event, directory, currentExtensions)
            if (childFiles.some(filePath => {
                const extension = this.getExtension(filePath, true);
                return extensions?.includes(extension);
            })) {
                return true;
            }
            const childDirectories = await this.getDirectories(event, directory)
            for (let index = 0; index < childDirectories.length; index++) {
                const dirPath = childDirectories[index]
                const supportFileExists = await this.checkContainFiles(event, dirPath, extensions)
                if (supportFileExists) {
                    return true
                }
            }
            // const promises = childDirectories.map(async (dirPath): Promise<boolean> => {
            //     return await this.supportFileExists(event, dirPath, extensions)
            // });
            // return (await Promise.all(promises)).some((result) => result === true);
        }
        return false
    }

    /**
    * 获取文件后缀名
    * @param url 
    * @param toLowerCase 是否转换为小写 
    * @returns 
    */
    private getExtension(url: string, toLowerCase?: boolean): string {
        if (!url)
            return "";
        const lastDotPosition = url.lastIndexOf(".");
        if (lastDotPosition < 0) {
            return "";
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

    private isDirectoryExists = async (event: any, options: { path: string, bookmark: any }) => {
        // return fs.existsSync(args);
        let stopAccessingSecurityScopedResource: Function | undefined;
        try {
            if (options?.bookmark) {
                stopAccessingSecurityScopedResource = app.startAccessingSecurityScopedResource(options?.bookmark)
            }
            const stat = await fs.stat(options.path)
            // return stat.size > 0;
            return stat.isDirectory();
        }
        catch (e) {
            return false;
        }
        finally {
            if (stopAccessingSecurityScopedResource) {
                stopAccessingSecurityScopedResource();
                stopAccessingSecurityScopedResource = undefined;
            }
        }
    }

    private getPathSep = async () => {
        return path.sep;
    }
}