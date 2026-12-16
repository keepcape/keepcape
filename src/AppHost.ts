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
import { bindUserSession } from "./user/userQueries";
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
import { bindAppCache } from "./app-shell/appCache";

export type { IHostContext } from "./IHostContext";

//prevent multiple calls to start()
let startPromise: Promise<IHostContext> | undefined;

/**
 * Platform-agnostic app host bootstrap.
 * Other hosts (Electron / native / Obsidian) should extend this class
 * and override storage, http, device, or locale factories.
 */
export abstract class AppHost {
    private httpClient: IHttpClient;
    private internalUrlBuilder: IInternalUrlBuilder;
    private device: IDevice;
    private locale: ILocale;
    private storage: IStorage;
    private rawStorage?: IStorage;
    private readonly storageOptions: VueStorageOptions = {};
    private events: IEventEmitter;
    private crypto: ICrypto;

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

    protected async createGlobalWorker(): Promise<IGlobalWorker> {
        const { GlobalWorker } = await import("./workers");
        const WorkerCtor = (await import("./workers/global.worker.ts?worker")).default;
        return new GlobalWorker(new WorkerCtor());
    }

    protected async createOpfsWorker(): Promise<IOPFSWorker> {
        const { OPFSWorker } = await import("./fileVisitor");
        const WorkerCtor = (await import("./fileVisitor/opfs.worker.ts?worker")).default;
        return new OPFSWorker(new WorkerCtor());
    }

    protected async createFileVisitor(services: IHostCoreServices): Promise<IFileVisitor> {
        const { WebFileVisitor } = await import("./fileVisitor");
        return new WebFileVisitor(services.httpClient, services.storage.kv, await this.createOpfsWorker());
    }

    protected async createFileImporter(
        fileVisitor: IFileVisitor,
        simpleIdProvider: ISimpleIdProvider,
    ): Promise<IFileImporter> {
        const { WebFileImporter } = await import("@/resource/import");
        return new WebFileImporter(fileVisitor, simpleIdProvider);
    }

    protected async createFileUrlParser(
        services: IHostCoreServices,
        fileVisitor: IFileVisitor,
    ): Promise<IFileUrlParser> {
        const { WebFileUrlParser } = await import("./reader/WebFileUrlParser");
        const { FilePackageProvider } = await import("./reader/FilePackageProvider");
        const { createRemoteDownloadResolvers } = await import("./bookshelf/remoteDownloadResolvers");
        bindAppCache({
            fileVisitor,
            storage: services.storage,
            events: services.events,
        });
        return new WebFileUrlParser(
            services.httpClient,
            services.internalUrlBuilder,
            services.locale,
            createRemoteDownloadResolvers(),
            new FilePackageProvider({ apiClient: services.apiClient }),
            fileVisitor,
            services.events,
        );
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

    protected createClipboard(): IClipboard {
        return new WebClipboard();
    }

    protected createRequestReview(): IHostContext["requestReview"] {
        return undefined;
    }

    /** Native hosts open a book that arrived with the process launch. */
    protected createOpenLaunchFile(): IHostContext["openLaunchFile"] {
        return undefined;
    }

    protected createGoogleDrivePicker(): IHostContext["pickGoogleDriveFiles"] {
        return undefined;
    }

    protected createUrlOpener(): IUrlOpener {
        return new DefaultUrlOpener();
    }

    protected usesEmbeddedOauth() {
        return false;
    }

    protected createOauthAuthorize(deps: {
        apiClient: IHostCoreServices["apiClient"]
        account: IHostContext["account"]
        events: IHostCoreServices["events"]
        notifier: DomNotifier
        registerDevice?: () => Promise<void>
        fileConfig: AppConfigFile
    }): IOauthAuthorize {
        return new WebOauthAuthorize({
            apiClient: deps.apiClient,
            account: deps.account,
            events: deps.events,
            openWindow: () => (typeof window === "undefined" ? null : window.open("about:blank")),
        });
    }

    protected createNetdiskAuthorize(deps: {
        apiClient: IHostCoreServices["apiClient"]
        account: IHostContext["account"]
        events: IHostCoreServices["events"]
        notifier: DomNotifier
        registerDevice?: () => Promise<void>
        fileConfig: AppConfigFile
    }): INetdiskAuthorize {
        return new WebNetdiskAuthorize({
            apiClient: deps.apiClient,
            openWindow: () => (typeof window === "undefined" ? null : window.open("about:blank")),
        });
    }

    protected createTtsFactory(): IHostContext["createTts"] {
        return undefined;
    }

    protected createPayment(context: IHostContext): IHostContext["payment"] {
        const pay = new WebPayment({
            apiClient: context.apiClient,
            account: context.account,
            appConfig: context.appConfig,
        });
        return {
            purchase: (platform, goodsId, skuId, options) => pay.purchase(platform, goodsId, skuId, options),
            cancel: () => pay.cancel(),
            restoreCompletedTransactions: (products) => pay.restoreCompletedTransactions(products),
        };
    }

    protected resolveAppPackageHref(): Promise<string | undefined> {
        return Promise.resolve(undefined);
    }

    protected async onStarted(_context: IHostContext) {
        return;
    }

    private async buildHostCoreServices(): Promise<IHostCoreServices> {
        BrowserCapabilities.setBrowserName(await this.getBrowserName());
        const baseUrl = await this.getBaseUrl();
        const preventCacheHash = this.getPreventCacheHash();
        const httpClient = await this.getHttpClient();
        const device = await this.getDevice();
        this.applyHandheldDefaults(device);
        const events = await this.getEvents();
        const storage = await this.getStorage();
        const internalUrlBuilder = await this.getInternalUrlBuilder(baseUrl, preventCacheHash);
        const locale = await this.getLocale(device, httpClient);
        const fileConfig = await loadAppConfig(httpClient, internalUrlBuilder);
        const crypto = await this.getCrypto();
        const { ApiClient } = await import("./api/ApiClient");
        const apiSettings = await createRuntimeApiSettings(
            fileConfig.apiSettings,
            internalUrlBuilder,
            async () => device.getId(),
        );
        const apiClient = new ApiClient(httpClient, device, crypto, apiSettings);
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
            appConfig: fileConfig,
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
        });
        const registerDevice = () => deviceService.ensureRegistered();
        services.apiClient.setEnsureDeviceRegistered(registerDevice);
        const notifier = new DomNotifier();
        const account = new Account({
            apiClient: services.apiClient,
            storage: rawKv,
            events: services.events,
        });
        this.storageOptions.owner = account;
        const verifyCode = new VerifyCode(services.apiClient);
        const accessTokenAppender = new AccessTokenAppender(account);
        services.apiClient.requestHandler = (data, options) =>
            accessTokenAppender.appendAccessToken(data, options);
        const aiQuota = new AiQuota({
            apiClient: services.apiClient,
            account,
            locale: services.locale,
            notifier,
        });
        const authorizeDeps = {
            apiClient: services.apiClient,
            account,
            events: services.events,
            notifier,
            registerDevice,
            fileConfig: services.appConfig,
        };
        const oauthAuthorize = this.createOauthAuthorize(authorizeDeps);
        const netdiskAuthorize = this.createNetdiskAuthorize(authorizeDeps);
        const passport = new WebPassport({
            apiClient: services.apiClient,
            account,
            crypto: services.crypto,
            events: services.events,
            locale: services.locale,
            notifier,
            registerDevice,
            oauthAuthorize,
        });
        const isWXAppInstalled = () => this.isWXAppInstalled();
        await services.locale.changeLanguage(services.device.getLanguage());

        const settings = new AppSettings(services.storage.kv);
        await settings.hydrate({
            supportedLanguages: services.locale.getSupportedLanguages().map((item) => item.code),
        });

        const globalWorker = await this.createGlobalWorker();
        const fileVisitor = await this.createFileVisitor(services);
        const fileUrlParser = await this.createFileUrlParser(services, fileVisitor);
        const { SimpleIdProvider } = await import("./fileVisitor/SimpleIdProvider");
        const simpleIdProvider = new SimpleIdProvider(fileUrlParser, globalWorker);
        const fileImporter = await this.createFileImporter(fileVisitor, simpleIdProvider);
        const fontActivator = new FontActivator({
            httpClient: services.httpClient,
            internalUrlBuilder: services.internalUrlBuilder,
            fileVisitor,
        });
        const fontLoader = this.createFontLoader({
            notifier: {
                error: (message, options) => useNotifier().error(message, options),
            },
            locale: services.locale,
            device: services.device,
            storage: services.storage.kv,
            fileVisitor,
            fontActivator,
        });
        await fontLoader.initialize();
        const { OssUploader } = await import("./oss");
        const { OfficialObjectBackend } = await import("./object-store");
        const { CloudSyncSettingsStore, CloudAccountPrefs, CloudDataSynchronizer } = await import("./cloud");
        const { isPaidPlanTier, resolveUserPlanTier } = await import("./user-center/plans/planTypes");
        const oss = new OssUploader({
            apiClient: services.apiClient,
            globalWorker,
        });
        const objectBackend = new OfficialObjectBackend(oss);
        const cloudSyncSettings = new CloudSyncSettingsStore(services.storage.kv);
        const cloudAccountPrefs = new CloudAccountPrefs({
            apiClient: services.apiClient,
            account,
        });
        let payment: IHostContext["payment"];
        let cloudSynchronizer: InstanceType<typeof CloudDataSynchronizer> | undefined;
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
            fileImporter,
            fileUrlParser,
            oss,
            objectBackend,
            cloudSyncSettings,
            cloudAccountPrefs,
            get cloudSynchronizer() {
                cloudSynchronizer ??= new CloudDataSynchronizer({
                    events: context.events,
                    apiClient: context.apiClient,
                    httpClient: context.httpClient,
                    storage: context.storage,
                    account: context.account,
                    objectBackend,
                    fileVisitor,
                    globalWorker,
                    settings: cloudSyncSettings,
                    canSync: (user) => isPaidPlanTier(resolveUserPlanTier(user as User | undefined)),
                });
                return cloudSynchronizer;
            },
            touchReadingProgress: (input) =>
                import("./bookshelf/applyReadingProgress").then(({ applyReadingProgress }) =>
                    applyReadingProgress(context.storage, context.owner, input),
                ),
            aiMetadata: {
                resolveUsableModel: () =>
                    import("./bookshelf/aiMetadata/extractAiMetadata").then(({ resolveUsableAiModel }) =>
                        resolveUsableAiModel(
                            { kv: context.storage.kv, account: context.account, locale: context.locale },
                            context.events,
                        ),
                    ),
                extract: (options) =>
                    import("./bookshelf/aiMetadata/extractAiMetadata").then(({ extractAiMetadata }) =>
                        extractAiMetadata(
                            {
                                apiClient: context.apiClient,
                                account: context.account,
                                aiQuota: context.aiQuota,
                                storage: context.storage,
                                crypto: context.crypto,
                                events: context.events,
                                locale: context.locale,
                                httpClient: context.httpClient,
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
            clipboard: this.createClipboard(),
            createTts: this.createTtsFactory(),
            requestReview: this.createRequestReview(),
            openLaunchFile: this.createOpenLaunchFile(),
            usesEmbeddedOauth: this.usesEmbeddedOauth(),
            pickGoogleDriveFiles: this.createGoogleDrivePicker(),
            get payment() {
                payment ??= host.createPayment(context);
                return payment;
            },
            urlOpener: this.createUrlOpener(),
            resolveAppPackageHref: () => this.resolveAppPackageHref(),
        };
        await this.applyAppearance(context);
        settings.subscribe((change) => {
            void this.applyAppearance(context, change);
        });
        bindUserSession(services.events);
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
