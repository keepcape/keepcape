import { BrowserCapabilities, type IDevice, type IEventEmitter, type IFontLoader, type ILocale } from "@foxycape/core/kernal";
import type { ICrypto } from "@foxycape/core/kernal/crypto/ICrypto";
import type { IHttpClient } from "@foxycape/core/kernal/network/IHttpClient";
import type { IInternalUrlBuilder } from "@foxycape/core/kernal/services/internalUrlBuilder/IInternalUrlBuilder";
import type { IFileUrlParser } from "@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser";
import type { ISimpleIdProvider } from "@foxycape/core/kernal/services/identity/ISimpleIdProvider";
import { initializeCustomHtmlOptionDefaults } from "./mediaTypes/html/CustomHtmlOptions";
import { initializeCustomPdfOptionDefaults } from "./mediaTypes/pdf/CustomPdfOptions";
import { AppConstants } from "./AppConstants";
import { createRuntimeApiSettings, loadAppConfig } from "./config/appConfig";
import type { IFileImporter } from "@/resource";
import type { IClipboard, IFileVisitor, IOPFSWorker } from "./fileVisitor";
import { supportFilePicker, WebClipboard } from "./fileVisitor";
import { getHostContext, hasHostContext, setHostContext } from "./hostContext";
import type { IHostContext, IHostCoreServices } from "./IHostContext";
import { AppSettings, applyAppColorScheme, type AppearanceField, type SettingsChange } from "./settings";
import { applyReaderThemeToAll, resolveReaderThemeName } from "./theme/apply-reader-theme";
import type { IStorage } from "./storage/IStorage";
import type { VueStorageOptions } from "./stores/vue/vueStorageShared";
import { DeviceService } from "./api/DeviceService";
import { isNotLoginResponse } from "./api/ApiConstants";
import { DomNotifier } from "./notifier/DomNotifier";
import { Account, AccessTokenAppender, AiQuota, VerifyCode, WebOauthAuthorize, WebPassport, type IOauthAuthorize } from "./account";
import type { INetdiskAuthorize } from "./netdisk/INetdiskAuthorize";
import { WebNetdiskAuthorize } from "./netdisk/WebNetdiskAuthorize";
import type { AppConfigFile } from "./config/appConfig";
import { SimpleLocale } from "./i18n/SimpleLocale";
import { createUserSession } from "./user/userQueries";
import type { IUserSession } from "./user/IUserSession";
import type { User } from "./user/types";
import { requestLogin } from "./user/UserEventNames";
import type { IGlobalWorker } from "./workers";
import type { IAppWindow } from "./window/IAppWindow";
import { useNotifier } from "./notifier/useNotifier";
import { FontActivator } from "./services/font/FontActivator";
import { FontLoader, type FontLoaderDependencies } from "./services/font/FontLoader";
import { WebPayment } from "./payment/WebPayment";
import { ensureReadableStreamAsyncIterator } from "./lib/ensureReadableStreamAsyncIterator";
import type { IUrlOpener } from "./urlHandlers/IUrlOpener";
import { DefaultUrlOpener } from "./urlHandlers/DefaultUrlOpener";
import { createAppServices, createNetdiskCredentialsFromHost } from "./createAppServices";
import { registerAppCacheFeatures } from "./app-shell/registerCacheFeatures";
import { resetAiTranslator } from "./ai/translator";
import { bindAiTranslatorReset } from "./services/translator";
import type { INetdiskCredentials } from "./netdisk/INetdiskCredentials";
import type { IAppServices } from "./IAppServices";
import type { IGoogleDrive } from "./bookshelf/google-drive/IGoogleDrive";
import type { IFilePackageProvider } from "./reader/IFilePackageProvider";
import type { IFileStorage } from "./data-sync/sync-source/storage/IFileStorage";

export type { IHostContext } from "./IHostContext";

//prevent multiple calls to start()
let startPromise: Promise<IHostContext> | undefined;

/**
 * Platform-agnostic app host bootstrap.
 * Other hosts (Electron / native / Obsidian) should extend this class
 * and override storage, http, device, or locale factories.
 */
export abstract class AppHost {
    private httpClient?: IHttpClient;
    private internalUrlBuilder?: IInternalUrlBuilder;
    private device?: IDevice;
    private locale?: ILocale;
    private storage?: IStorage;
    private rawStorage?: IStorage;
    private readonly storageOptions: VueStorageOptions = {};
    private events?: IEventEmitter;
    private crypto?: ICrypto;
    private appConfig?: AppConfigFile;
    private apiClient?: IHostCoreServices["apiClient"];
    private notifier?: DomNotifier;
    private account?: IHostContext["account"];
    private verifyCode?: IHostContext["verifyCode"];
    private aiQuota?: IHostContext["aiQuota"];
    private passport?: IHostContext["passport"];
    private settings?: IHostContext["settings"];
    private registerDevice?: () => Promise<void>;
    private globalWorker?: IGlobalWorker;
    private opfsWorker?: IOPFSWorker;
    private fileVisitor?: IFileVisitor;
    private fileUrlParser?: IFileUrlParser;
    private simpleIdProvider?: ISimpleIdProvider;
    private fileImporter?: IFileImporter;
    private fontActivator?: IHostContext["fontActivator"];
    private fontLoader?: IFontLoader;
    private oss?: IHostContext["oss"];
    private objectBackend?: IHostContext["objectBackend"];
    private cloudSyncSettings?: IHostContext["cloudSyncSettings"];
    private cloudAccountPrefs?: IHostContext["cloudAccountPrefs"];
    private cloudSynchronizer?: IHostContext["cloudSynchronizer"];
    private createCloudSynchronizer?: (context: IHostContext) => IHostContext["cloudSynchronizer"];
    private getSyncFiles?: () => IFileStorage | undefined;
    private clipboard?: IClipboard;
    private urlOpener?: IUrlOpener;
    private oauthAuthorize?: IOauthAuthorize;
    private netdiskAuthorize?: INetdiskAuthorize;
    private netdiskCredentials?: INetdiskCredentials;
    private appServices?: IAppServices;
    private googleDrive?: IGoogleDrive;
    private payment?: IHostContext["payment"];
    private userSession?: IUserSession;

    protected getUserSession(): IUserSession {
        if (!this.userSession) {
            this.userSession = createUserSession();
        }
        return this.userSession;
    }

    protected async getHttpClient() {
        if (!this.httpClient) {
            const { HttpClient } = await import("@foxycape/core/kernal/network/HttpClient");
            this.httpClient = new HttpClient();
        }
        return this.httpClient;
    }

    protected async getDevice() {
        if (!this.device) {
            const { WebBrowser } = await import("@foxycape/core/kernal/device/WebBrowser");
            this.device = new WebBrowser();
        }
        return this.device;
    }

    protected async getEvents() {
        if (!this.events) {
            const { EventEmitter } = await import("@foxycape/core/kernal");
            this.events = new EventEmitter();
        }
        return this.events;
    }

    protected async getStorage() {
        if (!this.storage) {
            const { WebStorage } = await import("@/storage/WebStorage");
            const { VueStorage } = await import("./stores/VueStorage");
            const rawStorage = new WebStorage({ dbName: AppConstants.dbName });
            rawStorage.bindFileVisitorLoader(() => this.getFileVisitor());
            this.rawStorage = rawStorage;
            this.storageOptions.events = await this.getEvents();
            this.storage = new VueStorage(rawStorage, this.storageOptions);
        }
        return this.storage;
    }

    protected async getCrypto() {
        if (!this.crypto) {
            const { WebCrypto } = await import("@foxycape/core/kernal/crypto/WebCrypto");
            this.crypto = new WebCrypto();
        }
        return this.crypto;
    }

    protected async getInternalUrlBuilder(baseUrl: string, preventCacheHash?: string) {
        if (!this.internalUrlBuilder) {
            const { DefaultInternalUrlBuilder } = await import(
                "@foxycape/core/kernal/services/internalUrlBuilder/DefaultInternalUrlBuilder"
            );
            this.internalUrlBuilder = new DefaultInternalUrlBuilder(baseUrl, preventCacheHash ?? "");
        }
        return this.internalUrlBuilder;
    }

    protected async getBaseUrl() {
        const { getAbsoluteDir, getCurrentBaseUrl } = await import("@foxycape/core/kernal/common/url");
        return getCurrentBaseUrl() + getAbsoluteDir(window.location.href);
    }

    protected getPreventCacheHash() {
        return AppConstants.preventCacheHash;
    }

    protected async getLocale(device: IDevice, httpClient: IHttpClient): Promise<ILocale> {
        if (!this.locale) {
            const { SimpleLocale } = await import("./i18n/SimpleLocale");
            this.locale = new SimpleLocale(device, httpClient);
        }
        return this.locale;
    }

    protected async getAppConfig(): Promise<AppConfigFile> {
        if (!this.appConfig) {
            this.appConfig = await loadAppConfig(
                await this.getHttpClient(),
                await this.getInternalUrlBuilder(await this.getBaseUrl(), this.getPreventCacheHash()),
            );
        }
        return this.appConfig;
    }

    protected async getApiClient(): Promise<IHostCoreServices["apiClient"]> {
        if (!this.apiClient) {
            const httpClient = await this.getHttpClient();
            const device = await this.getDevice();
            const internalUrlBuilder = await this.getInternalUrlBuilder(
                await this.getBaseUrl(),
                this.getPreventCacheHash(),
            );
            const { ApiClient } = await import("./api/ApiClient");
            const apiSettings = await createRuntimeApiSettings(
                (await this.getAppConfig()).apiSettings,
                internalUrlBuilder,
                async () => device.getId(),
            );
            this.apiClient = new ApiClient(
                httpClient,
                device,
                await this.getCrypto(),
                apiSettings,
                async () => (await this.getStorage()).deviceSignKey,
            );
        }
        return this.apiClient;
    }

    protected getNotifier(): DomNotifier {
        if (!this.notifier) {
            this.notifier = new DomNotifier();
        }
        return this.notifier;
    }

    protected async getAccount(): Promise<IHostContext["account"]> {
        if (!this.account) {
            const storage = await this.getStorage();
            this.account = new Account({
                apiClient: await this.getApiClient(),
                storage: this.rawStorage?.kv ?? storage.kv,
                events: await this.getEvents(),
                userSession: this.getUserSession(),
            });
            this.storageOptions.owner = this.account;
        }
        return this.account;
    }

    protected async getVerifyCode(): Promise<IHostContext["verifyCode"]> {
        if (!this.verifyCode) {
            this.verifyCode = new VerifyCode(await this.getApiClient());
        }
        return this.verifyCode;
    }

    protected async getAiQuota(): Promise<IHostContext["aiQuota"]> {
        if (!this.aiQuota) {
            this.aiQuota = new AiQuota({
                apiClient: await this.getApiClient(),
                account: await this.getAccount(),
                locale: await this.getLocale(await this.getDevice(), await this.getHttpClient()),
                notifier: this.getNotifier(),
            });
        }
        return this.aiQuota;
    }

    protected async getAuthorizeDeps() {
        return {
            apiClient: await this.getApiClient(),
            account: await this.getAccount(),
            events: await this.getEvents(),
            notifier: this.getNotifier(),
            registerDevice: this.registerDevice,
            fileConfig: await this.getAppConfig(),
        };
    }

    protected async getOauthAuthorize(): Promise<IOauthAuthorize> {
        if (!this.oauthAuthorize) {
            const deps = await this.getAuthorizeDeps();
            this.oauthAuthorize = new WebOauthAuthorize({
                apiClient: deps.apiClient,
                account: deps.account,
                events: deps.events,
                userSession: this.getUserSession(),
                openWindow: () => (typeof window === "undefined" ? null : window.open("about:blank")),
            });
        }
        return this.oauthAuthorize;
    }

    protected async getNetdiskCredentials(): Promise<INetdiskCredentials> {
        if (!this.netdiskCredentials) {
            this.netdiskCredentials = createNetdiskCredentialsFromHost({
                apiClient: await this.getApiClient(),
                storage: await this.getStorage(),
            });
        }
        return this.netdiskCredentials;
    }

    protected async getNetdiskAuthorize(): Promise<INetdiskAuthorize> {
        if (!this.netdiskAuthorize) {
            const deps = await this.getAuthorizeDeps();
            this.netdiskAuthorize = new WebNetdiskAuthorize({
                apiClient: deps.apiClient,
                credentials: await this.getNetdiskCredentials(),
                openWindow: () => (typeof window === "undefined" ? null : window.open("about:blank")),
            });
        }
        return this.netdiskAuthorize;
    }

    protected async getPassport(): Promise<IHostContext["passport"]> {
        if (!this.passport) {
            const httpClient = await this.getHttpClient();
            this.passport = new WebPassport({
                apiClient: await this.getApiClient(),
                account: await this.getAccount(),
                crypto: await this.getCrypto(),
                events: await this.getEvents(),
                locale: await this.getLocale(await this.getDevice(), httpClient),
                notifier: this.getNotifier(),
                registerDevice: this.registerDevice,
                oauthAuthorize: await this.getOauthAuthorize(),
            });
        }
        return this.passport;
    }

    protected async getSettings(): Promise<IHostContext["settings"]> {
        if (!this.settings) {
            this.settings = new AppSettings((await this.getStorage()).kv);
        }
        return this.settings;
    }

    protected async getGlobalWorker(): Promise<IGlobalWorker> {
        if (!this.globalWorker) {
            const { GlobalWorker } = await import("./workers");
            const WorkerCtor = (await import("./workers/global.worker.ts?worker")).default;
            this.globalWorker = new GlobalWorker(new WorkerCtor());
        }
        return this.globalWorker;
    }

    protected async getOpfsWorker(): Promise<IOPFSWorker> {
        if (!this.opfsWorker) {
            const { OPFSWorker } = await import("./fileVisitor");
            const WorkerCtor = (await import("./fileVisitor/opfs.worker.ts?worker")).default;
            this.opfsWorker = new OPFSWorker(new WorkerCtor());
        }
        return this.opfsWorker;
    }

    protected async getFileVisitor(): Promise<IFileVisitor> {
        if (!this.fileVisitor) {
            const { WebFileVisitor } = await import("./fileVisitor");
            const { bindRemoteDownload } = await import("./cache/remoteDownloadSession");
            this.fileVisitor = new WebFileVisitor(
                await this.getHttpClient(),
                (await this.getStorage()).kv,
                await this.getOpfsWorker(),
                { trackDownload: bindRemoteDownload },
            );
            if (this.rawStorage && "bindFileVisitor" in this.rawStorage) {
                (this.rawStorage as { bindFileVisitor: (visitor: IFileVisitor) => void }).bindFileVisitor(
                    this.fileVisitor,
                );
            }
        }
        return this.fileVisitor;
    }

    /** Book files from the current sync source. The synchronizer is created on first download. */
    protected async getFilePackageProvider(): Promise<IFilePackageProvider> {
        const { SyncFilePackageProvider } = await import("./reader/SyncFilePackageProvider");
        return new SyncFilePackageProvider({
            lookup: { storage: await this.getStorage(), owner: await this.getAccount() },
            getFiles: () => {
                const files = this.getSyncFiles?.();
                if (!files) {
                    throw new Error("Sync file storage is unavailable");
                }
                return files;
            },
        });
    }

    protected async getFileUrlParser(): Promise<IFileUrlParser> {
        if (!this.fileUrlParser) {
            const { WebFileUrlParser } = await import("./reader/WebFileUrlParser");
            const { createRemoteDownloadResolvers } = await import("./bookshelf/remoteDownloadResolvers");
            const httpClient = await this.getHttpClient();
            const device = await this.getDevice();
            const storage = await this.getStorage();
            const owner = await this.getAccount();
            const lookup = { storage, owner };
            const locale = await this.getLocale(device, httpClient);
            const services = this.appServices;
            if (!services) {
                throw new Error("App services are not assembled");
            }
            this.fileUrlParser = new WebFileUrlParser(
                httpClient,
                await this.getInternalUrlBuilder(await this.getBaseUrl(), this.getPreventCacheHash()),
                locale,
                createRemoteDownloadResolvers({
                    lookup,
                    device,
                    locale,
                    credentials: services.netdiskCredentials,
                    baidu: services.baidu,
                    dropbox: services.dropbox,
                }),
                await this.getFilePackageProvider(),
                await this.getFileVisitor(),
                await this.getEvents(),
                lookup,
            );
        }
        return this.fileUrlParser;
    }

    protected async getSimpleIdProvider(): Promise<ISimpleIdProvider> {
        if (!this.simpleIdProvider) {
            const { SimpleIdProvider } = await import("./fileVisitor/SimpleIdProvider");
            this.simpleIdProvider = new SimpleIdProvider(
                await this.getFileUrlParser(),
                await this.getGlobalWorker(),
            );
        }
        return this.simpleIdProvider;
    }

    protected async getFileImporter(): Promise<IFileImporter> {
        if (!this.fileImporter) {
            const { WebFileImporter } = await import("@/resource/import");
            this.fileImporter = new WebFileImporter(
                await this.getFileVisitor(),
                await this.getSimpleIdProvider(),
            );
        }
        return this.fileImporter;
    }

    protected async getFontActivator(): Promise<IHostContext["fontActivator"]> {
        if (!this.fontActivator) {
            this.fontActivator = new FontActivator({
                httpClient: await this.getHttpClient(),
                internalUrlBuilder: await this.getInternalUrlBuilder(
                    await this.getBaseUrl(),
                    this.getPreventCacheHash(),
                ),
                fileVisitor: await this.getFileVisitor(),
            });
        }
        return this.fontActivator;
    }

    protected async getOss(): Promise<IHostContext["oss"]> {
        if (!this.oss) {
            const { OssUploader } = await import("./oss");
            this.oss = new OssUploader({
                apiClient: await this.getApiClient(),
                globalWorker: await this.getGlobalWorker(),
            });
        }
        return this.oss;
    }

    protected async getObjectBackend(): Promise<IHostContext["objectBackend"]> {
        if (!this.objectBackend) {
            const { OfficialObjectBackend } = await import("./object-store");
            this.objectBackend = new OfficialObjectBackend(await this.getOss());
        }
        return this.objectBackend;
    }

    protected async getCloudSyncSettings(): Promise<IHostContext["cloudSyncSettings"]> {
        if (!this.cloudSyncSettings) {
            const { CloudSyncSettingsStore } = await import("./cloud");
            this.cloudSyncSettings = new CloudSyncSettingsStore((await this.getStorage()).kv);
        }
        return this.cloudSyncSettings;
    }

    protected async getCloudAccountPrefs(): Promise<IHostContext["cloudAccountPrefs"]> {
        if (!this.cloudAccountPrefs) {
            const { CloudAccountPrefs } = await import("./cloud");
            this.cloudAccountPrefs = new CloudAccountPrefs({
                apiClient: await this.getApiClient(),
                account: await this.getAccount(),
            });
        }
        return this.cloudAccountPrefs;
    }

    protected bindCloudSynchronizerFactory(
        create: (context: IHostContext) => IHostContext["cloudSynchronizer"],
    ) {
        this.createCloudSynchronizer = create;
    }

    protected getCloudSynchronizer(context: IHostContext): IHostContext["cloudSynchronizer"] {
        if (!this.cloudSynchronizer) {
            const create = this.createCloudSynchronizer;
            if (!create) {
                throw new Error("Cloud synchronizer is unavailable");
            }
            this.cloudSynchronizer = create(context);
        }
        return this.cloudSynchronizer;
    }

    /**
     * Whether the host can pick local directories.
     * Web defaults to File System Access API (`showDirectoryPicker`).
     * Electron / native hosts should override this to `true`.
     */
    protected supportChooseDirectories() {
        return supportFilePicker();
    }

    /**
     * Whether checkout can apply a referral code.
     * Store shells without offer pricing override this to `false`.
     */
    protected supportsPromotionCode() {
        return true;
    }

    /**
     * Font catalog for the whole app.
     * Browser-extension hosts override this to use `chrome.fontSettings`.
     */
    protected createFontLoader(dependencies: FontLoaderDependencies): IFontLoader {
        return new FontLoader(dependencies);
    }

    protected async getFontLoader(): Promise<IFontLoader> {
        if (!this.fontLoader) {
            const httpClient = await this.getHttpClient();
            this.fontLoader = this.createFontLoader({
                notifier: {
                    error: (message, options) => useNotifier().error(message, options),
                },
                locale: await this.getLocale(await this.getDevice(), httpClient),
                device: await this.getDevice(),
                storage: (await this.getStorage()).kv,
                fileVisitor: await this.getFileVisitor(),
                fontActivator: await this.getFontActivator(),
            });
        }
        return this.fontLoader;
    }

    protected createAppWindow(): IAppWindow | undefined {
        return undefined;
    }

    protected async isWXAppInstalled() {
        return true;
    }

    protected async setSystemMenuDisabled(_disabled: boolean) {
        return;
    }

    protected async setSystemStatusBarHidden(_hidden: boolean) {
        return;
    }

    protected async setSystemBarsContentStyle(_style: 'dark' | 'light' | null) {
        return;
    }

    protected getClipboard(): IClipboard {
        if (!this.clipboard) {
            this.clipboard = new WebClipboard();
        }
        return this.clipboard;
    }

    protected createRequestReview(): IHostContext["requestReview"] {
        return undefined;
    }

    /** Native hosts open a book that arrived with the process launch. */
    protected createOpenLaunchFile(): IHostContext["openLaunchFile"] {
        return undefined;
    }

    protected async googleDriveAccess() {
        return this.googleDrive?.ensureAccessToken();
    }

    protected createGoogleDrivePicker(): IHostContext["pickGoogleDriveFiles"] {
        return undefined;
    }

    protected getUrlOpener(): IUrlOpener {
        if (!this.urlOpener) {
            this.urlOpener = new DefaultUrlOpener();
        }
        return this.urlOpener;
    }

    protected usesEmbeddedOauth() {
        return false;
    }

    protected createTtsFactory(): IHostContext["createTts"] {
        return undefined;
    }

    protected getPayment(context: IHostContext): IHostContext["payment"] {
        if (!this.payment) {
            const pay = new WebPayment({
                apiClient: context.apiClient,
                account: context.account,
                appConfig: context.appConfig,
            });
            this.payment = {
                purchase: (platform, goodsId, skuId, options) => pay.purchase(platform, goodsId, skuId, options),
                cancel: () => pay.cancel(),
                restoreCompletedTransactions: (products) => pay.restoreCompletedTransactions(products),
            };
        }
        return this.payment;
    }

    protected resolveAppPackageHref(): Promise<string | undefined> {
        return Promise.resolve(undefined);
    }

    protected async onStarted(_context: IHostContext) {
        return;
    }

    private async buildHostCoreServices(): Promise<IHostCoreServices> {
        BrowserCapabilities.setBrowserName(await this.getBrowserName());
        const httpClient = await this.getHttpClient();
        const device = await this.getDevice();
        this.applyHandheldDefaults(device);
        const events = await this.getEvents();
        const storage = await this.getStorage();
        const internalUrlBuilder = await this.getInternalUrlBuilder(
            await this.getBaseUrl(),
            this.getPreventCacheHash(),
        );
        const locale = await this.getLocale(device, httpClient);
        const crypto = await this.getCrypto();
        const appConfig = await this.getAppConfig();
        const apiClient = await this.getApiClient();
        apiClient.responseHandler = async (response) => {
            if (isNotLoginResponse(response)) {
                requestLogin(events);
            }
        };
        return {
            httpClient,
            apiClient,
            storage,
            events,
            internalUrlBuilder,
            device,
            locale,
            crypto,
            appConfig,
        };
    }

    async start(): Promise<IHostContext> {
        if (hasHostContext()) {
            return getHostContext();
        }
        if (!startPromise) {
            startPromise = this.boot().catch((error) => {
                startPromise = undefined;
                throw error;
            });
        }
        return startPromise;
    }

    private async boot(): Promise<IHostContext> {
        ensureReadableStreamAsyncIterator();
        const services = await this.buildHostCoreServices();
        const baseUrl = await this.getBaseUrl();
        const preventCacheHash = this.getPreventCacheHash();
        const rawKv = this.rawStorage?.kv ?? services.storage.kv;
        const deviceService = new DeviceService({
            apiClient: services.apiClient,
            device: services.device,
            storage: rawKv,
            getCurrentLanguage: () => services.locale.getCurrentLanguage(),
            deviceSignKeyStore: async () => (await this.getStorage()).deviceSignKey,
        });
        const registerDevice = () => deviceService.ensureRegistered();
        this.registerDevice = registerDevice;
        services.apiClient.setEnsureDeviceRegistered(registerDevice);
        const account = await this.getAccount();
        const verifyCode = await this.getVerifyCode();
        const accessTokenAppender = new AccessTokenAppender(account);
        services.apiClient.requestHandler = (data, options) =>
            accessTokenAppender.appendAccessToken(data, options);
        const aiQuota = await this.getAiQuota();
        await this.getOauthAuthorize();
        const netdiskAuthorize = await this.getNetdiskAuthorize();
        const passport = await this.getPassport();
        const isWXAppInstalled = () => this.isWXAppInstalled();
        await services.locale.changeLanguage(services.device.getLanguage());

        const settings = await this.getSettings();
        await settings.hydrate({
            supportedLanguages: services.locale.getSupportedLanguages().map((item) => item.code),
        });

        const globalWorker = await this.getGlobalWorker();
        const fileVisitor = await this.getFileVisitor();
        const fontActivator = await this.getFontActivator();
        const fontLoader = await this.getFontLoader();
        await fontLoader.initialize();
        const oss = await this.getOss();
        const objectBackend = await this.getObjectBackend();
        const cloudSyncSettings = await this.getCloudSyncSettings();
        const cloudAccountPrefs = await this.getCloudAccountPrefs();
        const { createAccountTokenReader, createDataSynchronizer } = await import(
            "./data-sync/createDataSynchronizer"
        );
        const { authorizeBearer } = await import("./data-sync/sync-source/authorize-http");
        const { isPaidPlanTier, resolveUserPlanTier } = await import("./user-center/plans/planTypes");
        let dataSynchronizer: ReturnType<typeof createDataSynchronizer> | undefined;
        this.bindCloudSynchronizerFactory((context) => {
            dataSynchronizer = createDataSynchronizer({
                source: "official",
                events: context.events,
                apiClient: context.apiClient,
                httpClient: context.httpClient,
                apiBaseUrl: context.apiClient.apiSettings.endPoint,
                authorizeOfficial: authorizeBearer(createAccountTokenReader(context.account)),
                storage: context.storage,
                account: context.account,
                fileVisitor,
                globalWorker,
                settings: cloudSyncSettings,
                canSync: (user) => isPaidPlanTier(resolveUserPlanTier(user as User | undefined)),
            });
            return dataSynchronizer;
        });
        // eslint-disable-next-line @typescript-eslint/no-this-alias
        const host = this;
        const context: IHostContext = {
            ...services,
            account,
            owner: account,
            passport,
            netdiskAuthorize,
            verifyCode,
            aiQuota,
            baseUrl,
            preventCacheHash,
            isWXAppInstalled,
            registerDevice,
            settings,
            globalWorker,
            fileVisitor,
            fileImporter: undefined as unknown as IHostContext["fileImporter"],
            fileUrlParser: undefined as unknown as IHostContext["fileUrlParser"],
            oss,
            objectBackend,
            cloudSyncSettings,
            cloudAccountPrefs,
            get cloudSynchronizer() {
                return host.getCloudSynchronizer(context);
            },
            touchReadingProgress: (input) =>
                import("./bookshelf/applyReadingProgress").then(({ applyReadingProgress }) =>
                    applyReadingProgress(context.storage, context.owner, input),
                ),
            aiMetadata: {
                resolveUsableModel: () =>
                    import("./ai/llm/usableAiModel").then(({ resolveUsableAiModel }) =>
                        resolveUsableAiModel(
                            {
                                account: context.account,
                                modelProvider: context.services.modelProvider,
                            },
                        ),
                    ),
                extract: (options) =>
                    import("./bookshelf/aiMetadata/extractAiMetadata").then(({ extractAiMetadata }) =>
                        extractAiMetadata(
                            {
                                ...context,
                                isLoggedIn: () => context.services.userSession.isLoggedIn(),
                                llm: context.services.llm,
                                modelProvider: context.services.modelProvider,
                            },
                            options,
                        ),
                    ),
            },
            supportChooseDirectories: () => this.supportChooseDirectories(),
            supportsPromotionCode: () => this.supportsPromotionCode(),
            fontLoader,
            fontActivator,
            appWindow: this.createAppWindow(),
            setSystemMenuDisabled: (disabled) => this.setSystemMenuDisabled(disabled),
            setSystemStatusBarHidden: (hidden) => this.setSystemStatusBarHidden(hidden),
            setSystemBarsContentStyle: (style) => this.setSystemBarsContentStyle(style),
            clipboard: this.getClipboard(),
            createTts: this.createTtsFactory(),
            requestReview: this.createRequestReview(),
            openLaunchFile: this.createOpenLaunchFile(),
            usesEmbeddedOauth: this.usesEmbeddedOauth(),
            pickGoogleDriveFiles: this.createGoogleDrivePicker(),
            get payment() {
                return host.getPayment(context);
            },
            urlOpener: this.getUrlOpener(),
            resolveAppPackageHref: () => this.resolveAppPackageHref(),
            services: undefined as unknown as IAppServices,
        };
        context.services = createAppServices({
            device: context.device,
            locale: context.locale,
            payment: context.payment,
            appConfig: context.appConfig,
            apiClient: context.apiClient,
            account: context.account,
            storage: context.storage,
            httpClient: context.httpClient,
            netdiskAuthorize: context.netdiskAuthorize,
            globalWorker: context.globalWorker,
            fileVisitor: context.fileVisitor,
            clipboard: context.clipboard,
            pickGoogleDriveFiles: context.pickGoogleDriveFiles,
            netdiskCredentials: await this.getNetdiskCredentials(),
            events: context.events,
            createTts: context.createTts,
            userSession: this.getUserSession(),
            aiQuota: context.aiQuota,
        });
        registerAppCacheFeatures(context.services.appCache);
        bindAiTranslatorReset(resetAiTranslator);
        this.getUserSession().bind(context.events);
        this.appServices = context.services;
        this.googleDrive = context.services.googleDrive;
        this.netdiskCredentials = context.services.netdiskCredentials;
        this.getSyncFiles = () => {
            this.getCloudSynchronizer(context);
            return dataSynchronizer?.files;
        };
        context.fileUrlParser = await this.getFileUrlParser();
        context.fileImporter = await this.getFileImporter();
        await this.applyAppearance(context);
        settings.subscribe((change) => {
            void this.applyAppearance(context, change);
        });
        if (this.shouldDeferPrivacyStartup()) {
            context.privacyConsent = this.createPrivacyConsent(context);
            setHostContext(context);
            await this.onPrivacyConsentPending(context);
            return context;
        }
        await this.resumeDeferredStartup(context);
        return context;
    }

    /** Android overrides this when the privacy dialog must block the real startup. */
    protected shouldDeferPrivacyStartup() {
        return false;
    }

    protected createPrivacyConsent(_context: IHostContext): IHostContext["privacyConsent"] {
        return undefined;
    }

    protected async onPrivacyConsentPending(_context: IHostContext) {
        return;
    }

    /** Account session, cloud sync, then host listeners. Safe to call once consent is recorded. */
    protected async resumeDeferredStartup(context: IHostContext) {
        const accountReady = context.account.initialize();
        setHostContext(context);
        void accountReady.then(() => context.cloudSynchronizer.initialize()).catch(() => undefined);
        await this.onStarted(context);
    }

    protected async applyAppearance(context: IHostContext, change?: SettingsChange) {
        if (change?.namespace === "tabs" || change?.namespace === "reader") {
            return;
        }
        const keys = change?.keys;
        const shouldApplyLanguage = !keys || keys.includes("language");
        if (shouldApplyLanguage) {
            const language = context.settings.appearance.language || context.device.getLanguage();
            if (context.locale instanceof SimpleLocale) {
                await context.locale.stageLanguage(language);
            }
            this.applyDocumentLanguage(context);
            await context.locale.changeLanguage(language);
        }
        this.applyColorScheme(context, keys);
        void this.applyReaderTheme(context, keys);
    }

    protected applyDocumentLanguage(context: IHostContext) {
        if (typeof document === "undefined") {
            return;
        }
        const root = document.documentElement;
        // Fonts follow the device language (`html:lang(zh)`), not the UI locale.
        root.lang = context.device.getLanguage(context.locale.getCurrentLanguage(true), true);
        const uiLanguage = context.locale.getCurrentLanguage();
        const language = context.locale
            .getSupportedLanguages()
            .find((item) => item.code?.toLowerCase() === uiLanguage.toLowerCase());
        if (language?.dir?.toLowerCase() === "rtl") {
            root.setAttribute("dir", "rtl");
            return;
        }
        root.removeAttribute("dir");
    }

    private systemColorSchemeQuery?: MediaQueryList
    private systemColorSchemeHandler?: () => void

    protected applyColorScheme(context: IHostContext, keys?: AppearanceField[]) {
        const shouldApplyApp =
            !keys ||
            keys.includes("colorScheme") ||
            keys.includes("zoomFactor");
        if (typeof document !== "undefined" && shouldApplyApp) {
            const { appearance } = context.settings;
            const isDark = context.settings.getResolvedColorScheme(context.device.getOSThemeName()) === "dark";
            applyAppColorScheme(document.documentElement, {
                zoomFactor: appearance.zoomFactor,
                isDark,
            });
        }
        this.syncSystemColorSchemeListener(context);
    }

    private applyReaderTheme(context: IHostContext, keys?: AppearanceField[]) {
        const shouldApply =
            !keys ||
            keys.includes("followSystemReaderTheme") ||
            keys.includes("readerThemeName") ||
            keys.includes("colorScheme");
        if (!shouldApply) {
            return;
        }
        void applyReaderThemeToAll(this.resolveReaderThemeName(context));
    }

    private resolveReaderThemeName(context: IHostContext) {
        const { followSystemReaderTheme, readerThemeName } = context.settings.appearance;
        return resolveReaderThemeName(
            followSystemReaderTheme,
            readerThemeName,
            context.settings.getResolvedColorScheme(context.device.getOSThemeName()),
        );
    }

    private syncSystemColorSchemeListener(context: IHostContext) {
        if (typeof window === "undefined" || !window.matchMedia) {
            return;
        }
        const { appearance } = context.settings;
        const shouldListen = appearance.colorScheme === "system";
        if (!shouldListen) {
            this.unbindSystemColorScheme();
            return;
        }
        if (this.systemColorSchemeQuery) {
            return;
        }
        this.systemColorSchemeQuery = window.matchMedia("(prefers-color-scheme: dark)");
        this.systemColorSchemeHandler = () => {
            if (context.settings.appearance.colorScheme !== "system") {
                return;
            }
            this.applyColorScheme(context, ["colorScheme"]);
            this.applyReaderTheme(context, ["colorScheme"]);
        };
        this.systemColorSchemeQuery.addEventListener("change", this.systemColorSchemeHandler);
    }

    private unbindSystemColorScheme() {
        if (this.systemColorSchemeQuery && this.systemColorSchemeHandler) {
            this.systemColorSchemeQuery.removeEventListener("change", this.systemColorSchemeHandler);
        }
        this.systemColorSchemeQuery = undefined;
        this.systemColorSchemeHandler = undefined;
    }

    private applyHandheldDefaults(device: IDevice) {
        const deviceType = device.getDeviceType();
        const isHandheld = deviceType !== "desktop";
        initializeCustomHtmlOptionDefaults(deviceType);
        initializeCustomPdfOptionDefaults(deviceType);
        if (typeof document !== "undefined") {
            document.documentElement.classList.toggle("is-mobile", isHandheld);
        }
    }

    protected getBrowserName(): Promise<string> {
        return Promise.resolve(BrowserCapabilities.getBrowserName());
    }
}
