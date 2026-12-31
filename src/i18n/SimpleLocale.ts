import { DefaultLocale } from "@foxycape/core/kernal/i18n/DefaultLocale";
import { HttpClient, Language, WebBrowser, type IDevice } from "@foxycape/core/kernal";
import type { IHttpClient } from "@foxycape/core/kernal/network/IHttpClient";
import { resolveAssetUrl } from "@/config/assetBase";
import { getConfig } from "@/network/getConfig";

const FALLBACK_LANGUAGE = "en-us";

type SupportedLanguageJson = {
    code: string;
    title: string;
    nativeTitle?: string;
    dir?: string;
};

export class SimpleLocale extends DefaultLocale {
    private readonly device: IDevice;
    private readonly httpClient: IHttpClient;
    private preferredLanguage?: string;
    private loadedLanguage?: string;
    private loadedSupportedLanguages?: Language[];
    private loadToken = 0;

    constructor(device?: IDevice, httpClient?: IHttpClient) {
        super();
        this.device = device ?? new WebBrowser();
        this.httpClient = httpClient ?? new HttpClient();
    }

    /** Remember the next UI language without notifying listeners. */
    async stageLanguage(language: string) {
        await this.ensureSupportedLanguages();
        this.preferredLanguage = language?.replace("_", "-").toLowerCase();
    }

    override async changeLanguage(language: string) {
        await this.stageLanguage(language);
        const nextLanguage = this.getCurrentLanguage();
        await this.loadResources(nextLanguage);
        await super.changeLanguage(nextLanguage);
    }

    override getCurrentLanguage(excludeRegion?: boolean) {
        const defaultLanguage = FALLBACK_LANGUAGE;
        const supportedLanguages = this.getSupportedLanguages().map((item) => item.code);
        let finalLanguage = (
            this.preferredLanguage
            || this.device.getLanguage(defaultLanguage, false, supportedLanguages)
        )?.toLowerCase();

        if (finalLanguage) {
            finalLanguage = finalLanguage.replace("_", "-");
        }

        if (!supportedLanguages.find((code) => code.toLowerCase() == finalLanguage)) {
            if (finalLanguage == "zh") {
                finalLanguage = "zh-cn";
            } else {
                const prefix = finalLanguage?.split("-")[0];
                const matchedLanguage = supportedLanguages.find((code) => code.startsWith(prefix));
                finalLanguage = matchedLanguage ?? defaultLanguage;
            }
        }

        if (excludeRegion) {
            finalLanguage = finalLanguage.split("-")[0];
        }
        return finalLanguage;
    }

    override getSupportedLanguages(): Language[] {
        return this.loadedSupportedLanguages ?? this.getDefaultSupportedLanguages();
    }

    private ensureSupportedLanguages = async () => {
        if (!this.loadedSupportedLanguages) {
            await this.loadSupportedLanguages();
        }
    };

    private loadResources = async (language: string) => {
        if (this.loadedLanguage === language && this.resource && Object.keys(this.resource).length > 0) {
            return;
        }
        const token = ++this.loadToken;
        const resource = await this.fetchResources(language);
        if (token !== this.loadToken || !resource) {
            return;
        }
        this.resource = resource;
        this.loadedLanguage = language;
    };

    private fetchResources = async (language: string) => {
        try {
            const localeJson = await this.getTranslateData(language);
            if (!localeJson || Object.keys(localeJson).length === 0) {
                throw new Error(`empty locale file: ${language}`);
            }
            return localeJson;
        } catch (err) {
            console.warn("load locale fail. error:", err);
            if (language === FALLBACK_LANGUAGE) {
                return undefined;
            }
            try {
                const localeJson = await this.getTranslateData(FALLBACK_LANGUAGE);
                if (!localeJson || Object.keys(localeJson).length === 0) {
                    throw new Error(`empty locale file: ${FALLBACK_LANGUAGE}`);
                }
                return localeJson;
            } catch (fallbackErr) {
                console.warn("load locale fail. error:", fallbackErr);
                return undefined;
            }
        }
    };

    private loadSupportedLanguages = async () => {
        try {
            const supportedLanguagesJson = await getConfig<SupportedLanguageJson[]>(
                this.httpClient,
                [resolveAssetUrl("locales/supported_languages.json")],
                [],
            );
            if (!supportedLanguagesJson || supportedLanguagesJson.length == 0) {
                this.loadedSupportedLanguages = this.getDefaultSupportedLanguages();
            } else {
                this.loadedSupportedLanguages = supportedLanguagesJson.map((item) =>
                    new Language(item.code, item.title, item.nativeTitle ?? item.title, item.dir),
                );
            }
        } catch (err) {
            console.warn("load supportedLanguages fail. error:", err);
            this.loadedSupportedLanguages = this.getDefaultSupportedLanguages();
        }
        return this.loadedSupportedLanguages;
    };

    private getTranslateData = async (language: string) => {
        const translateUrl = resolveAssetUrl(`locales/${language}.json`);
        return await getConfig<Record<string, string>>(this.httpClient, [translateUrl], {});
    };

    private getDefaultSupportedLanguages = () => {
        const chineseLanguage = new Language("zh-cn", "中文(简体)", "中文(简体)");
        const englishLanguage = new Language("en-us", "English", "English");
        return [chineseLanguage, englishLanguage];
    };
}
