import { convertArrayBufferToString } from "@foxycape/core/kernal/common/encoding";
import { parseNumber } from "@foxycape/core/kernal/common/number";
import { isNullOrWhiteSpace } from "@foxycape/core/kernal/common/text";
import { checkIsAbsoluteUrl, checkIsBlobUrl } from "@foxycape/core/kernal/common/url";
import { compareTagName, getDocumentBody } from "@foxycape/core/kernal/html/finder";
import { getImageSize } from "@foxycape/core/kernal/html/image";
import { injectCssContent } from "@foxycape/core/kernal/html/injector";
import { getFormatDocument } from "@foxycape/core/kernal/html/parser";
import {
    asyncDebounce,
    BrowserCapabilities,
    ElementInitialNumberName,
    yieldToMain,
    EventNames,
    type IDocument,
    type IDocumentsProvider,
    type IEventEmitter,
    type ILogger,
} from "@foxycape/core/kernal";
import { HtmlOptions } from "@foxycape/core/mediaTypes/html/HtmlOptions";
import { HtmlSettings } from "@foxycape/core/mediaTypes/html/HtmlSettings";
import type { IHtmlDocument } from "@foxycape/core/mediaTypes/html/renderer/IHtmlDocument";
import type { HtmlLayoutMetrics } from "@foxycape/core/mediaTypes/html/renderer/layout/HtmlLayoutMetrics";
import { ContentLayoutCssVariableNames } from "@foxycape/core/mediaTypes/html/renderer/style/ContentLayoutCssVariableNames";
import type { IRendererViewport } from "@foxycape/core/kernal/IRendererViewport";
import errorImageUrl from "./error-image.png";
import type { IHtmlImageLoader, ImageElement, ImageSizeDescriptor } from "@foxycape/core/mediaTypes/html/renderer/image/IHtmlImageLoader";
import { createHtmlPlaceholderImageUrl, isHtmlPlaceholderImageUrl } from "@foxycape/core/mediaTypes/html/renderer/image/htmlImagePlaceholderUrl";
import { getImageFitStyles, getImageForcedHeightCss, getImageHeightRatioExpr } from "@foxycape/core/mediaTypes/html/renderer/image/htmlImageFitStyles";
import { createDownscaledImageBlob } from "./displayDecodeBitmap";
import {
    DISPLAY_BITMAP_ATTR,
    DISPLAY_EDGE_ATTR,
    DISPLAY_GENERATION_ATTR,
    DISPLAY_NEEDED_ATTR,
    canDownscaleImageMime,
    canonicalImageMime,
    clampDevicePixelRatio,
    planDisplayDecode,
    type DisplayDecodePlan,
    shouldReloadDisplayBitmap,
    sniffImageMime,
} from "./displayDecodeSize";
import { IMAGE_HEADER_PROBE_BYTES, readBlobImageHeaderSize, readImageHeaderSize } from "./readImageHeaderSize";

const HANDHELD_BACKGROUND_LONG_EDGE = 4096
const DISPLAY_WIDTH_ATTR = "data-display-width";
const DISPLAY_HEIGHT_ATTR = "data-display-height";
const SVG_USER_VIEWBOX_ATTR = "data-svg-view-box";
const SVG_USER_WIDTH_ATTR = "data-svg-image-width";
const SVG_USER_HEIGHT_ATTR = "data-svg-image-height";
const SVG_USER_X_ATTR = "data-svg-image-x";
const SVG_USER_Y_ATTR = "data-svg-image-y";
const SVG_SHELL_WIDTH_ATTR = "data-svg-shell-width";
const SVG_SHELL_HEIGHT_ATTR = "data-svg-shell-height";

const SVG_STYLE_CLASS = "lhx-svg";
const PRELOAD_IMAGE_COUNT = 5;
const SVG_STYLE = `.${SVG_STYLE_CLASS} {max-width: var(${ContentLayoutCssVariableNames.ColumnBoxWidth}) !important; width: auto !important; height: auto !important; }`;
const ONLY_ONE_IMAGE_STYLE = "*,p,div{text-align:center;margin-block:0 !important;margin-inline:auto !important;text-indent:0 !important;padding:0 !important;line-height:0 !important}";

const isDefaultPlaceholderUrl = (url: string | null | undefined): boolean => {
    if (isNullOrWhiteSpace(url)) {
        return true;
    }
    return isHtmlPlaceholderImageUrl(url);
};

const collectImageElements = (root: Document | Element): ImageElement[] => {
    const collected = root.querySelectorAll("img, image");
    if (collected.length > 0) {
        return [...collected] as ImageElement[];
    }
    return [
        ...root.getElementsByTagName("img"),
        ...root.getElementsByTagName("image"),
    ] as ImageElement[];
};

const isSvgImageElement = (element: Element) => compareTagName(element.tagName, "IMAGE");

const isSingleImageSvg = (svg: Element) => {
    const graphics = [...svg.children].filter((child) => {
        const name = child.tagName.toLowerCase();
        return name !== "title" && name !== "desc" && name !== "metadata";
    });
    return graphics.length === 1 && compareTagName(graphics[0].tagName, "IMAGE");
};

const readSvgUserLength = (value: string | null): number => {
    if (!value) {
        return 0;
    }
    const trimmed = value.trim();
    if (!trimmed || trimmed.includes("%")) {
        return 0;
    }
    if (/[a-z]/i.test(trimmed) && !trimmed.toLowerCase().endsWith("px")) {
        return 0;
    }
    const parsed = parseNumber(trimmed, 0);
    return parsed > 0 ? parsed : 0;
};

const applyStyles = (element: Element, styles: Record<string, string>, important = false) => {
    const style = (element as HTMLElement | SVGElement).style;
    if (!style) {
        const cssText = Object.entries(styles)
            .map(([name, value]) => important ? `${name}:${value} !important` : `${name}:${value}`)
            .join(";");
        element.setAttribute("style", cssText);
        return;
    }
    for (const [name, value] of Object.entries(styles)) {
        style.setProperty(name, value, important ? "important" : "");
    }
};

export class HtmlImageLoader implements IHtmlImageLoader {
    private readonly documentImageSizeMaps = new Map<IDocument, Map<string, ImageSizeDescriptor>>();
    private readonly blobUrls = new Map<IDocument, string[]>();
    private readonly pendingDisplayUrls = new Set<string>();
    private readonly handheldSourceBlobs = new WeakMap<ImageElement, { generation: number; blob: Blob | null; sourceUrl?: string }>();
    private readonly events: IEventEmitter;
    private readonly logger: ILogger;
    private isDisposed = false;

    constructor(
        private readonly documentsProvider: IDocumentsProvider<IHtmlDocument>,
        private readonly rendererViewport: IRendererViewport<HtmlLayoutMetrics>,
        private readonly htmlOptions: HtmlOptions
    ) {
        this.events = this.documentsProvider.owner.events;
        this.logger = this.documentsProvider.owner.loggerFactory.getLogger(this.constructor.name);
        this.bindEvents();
    }

    private bindEvents() {
        this.events.on(EventNames.LayoutChange, this.onLayoutChange);
        this.events.on(EventNames.DocumentLoad, this.onDocumentLoad);
        this.events.on(EventNames.DocumentDisposing, this.onDocumentDisposing);
        this.events.on(EventNames.ImageElementsVisible, this.delayLoadOnImageElementsVisible);
    }

    private unbindEvents() {
        this.events.off(EventNames.LayoutChange, this.onLayoutChange);
        this.events.off(EventNames.DocumentLoad, this.onDocumentLoad);
        this.events.off(EventNames.DocumentDisposing, this.onDocumentDisposing);
        this.events.off(EventNames.ImageElementsVisible, this.delayLoadOnImageElementsVisible);
    }

    private onDocumentDisposing = (doc: IDocument) => {
        this.revokeDocumentBlobUrls(doc);
        this.documentImageSizeMaps.delete(doc);
    };

    private addBlobUrl(doc: IDocument, url: string) {
        if (!checkIsBlobUrl(url)) {
            return;
        }
        const list = this.blobUrls.get(doc);
        if (!list) {
            this.blobUrls.set(doc, [url]);
            return;
        }
        if (list.indexOf(url) < 0) {
            list.push(url);
        }
    }

    private revokeDocumentBlobUrls(doc: IDocument) {
        const urls = this.blobUrls.get(doc);
        if (!urls) {
            return;
        }
        for (const url of urls) {
            this.revokeObjectURL(url);
        }
        this.blobUrls.delete(doc);
    }

    private removeTrackedBlobUrl(doc: IDocument, url: string) {
        const list = this.blobUrls.get(doc);
        if (!list) {
            return;
        }
        const next = list.filter((item) => item != url);
        if (next.length == 0) {
            this.blobUrls.delete(doc);
            return;
        }
        this.blobUrls.set(doc, next);
    }

    private onImageElementsVisible = async (map: Map<IHtmlDocument, Element[]>) => {
        if (this.isDisposed) {
            return;
        }
        for (const [doc, elements] of map.entries()) {
            if (this.isDisposed) {
                return;
            }
            await this.loadImages(doc, elements);
        }
    };

    private delayLoadOnImageElementsVisible = asyncDebounce(this.onImageElementsVisible, 100);

    private onLayoutChange = async () => {
        await this.delayResetAllImageSize();
    };

    private onDocumentLoad = async (doc: IDocument) => {
        if (this.isDisposed) {
            return;
        }
        await this.resetImageSize(doc);
    };

    private resetAllImageSize = async () => {
        if (this.isDisposed) {
            return;
        }
        for (const doc of this.documentsProvider.getLoadedDocuments()) {
            if (this.isDisposed) {
                return;
            }
            await this.resetImageSize(doc);
        }
    };

    private delayResetAllImageSize = asyncDebounce(this.resetAllImageSize, 100);

    /**
     * Preprocess document images (placeholder, size probing, inline styles).
     * Intended to be registered on documentPreprocesses.
     */
    async preprocessImages(doc: IDocument): Promise<void> {
        const htmlDocument = doc as IHtmlDocument;
        const ownerDocument = (await htmlDocument.getVirtualContentContainer())?.ownerDocument;
        if (!ownerDocument) {
            return;
        }
        await this.prepareImageSize(htmlDocument, ownerDocument);
        this.setImagePreviewUrl(ownerDocument);
        this.applyOnlyOneImageStyles(ownerDocument);
    }

    private setImagePreviewUrl(virtualDocument: Document) {
        const images = collectImageElements(virtualDocument);
        for (const image of images) {
            this.applyPreviewUrl(image, this.getImageUrl(image));
        }
    }

    private applyPreviewUrl(element: ImageElement, imageUrl: string) {
        const width = parseNumber(element.getAttribute("data-width"), 0);
        const height = parseNumber(element.getAttribute("data-height"), 0);
        const sizedPlaceholderUrl = createHtmlPlaceholderImageUrl(width, height);
        let previewUrl = element.getAttribute("data-preview-src");
        if (isDefaultPlaceholderUrl(previewUrl)) {
            previewUrl = sizedPlaceholderUrl;
            element.setAttribute("data-preview-src", sizedPlaceholderUrl);
        }

        if (!isNullOrWhiteSpace(imageUrl) && !isDefaultPlaceholderUrl(imageUrl)) {
            const currentDataSrc = element.getAttribute("data-src");
            if (isNullOrWhiteSpace(currentDataSrc) || !isDefaultPlaceholderUrl(currentDataSrc)) {
                element.setAttribute("data-src", imageUrl);
            }
        }

        this.setImageSource(element, previewUrl);
        element.setAttribute("data-preset-preview-url", "true");
        this.setImageStyle(element);
    }

    private setImageSource(element: ImageElement, url: string) {
        if (compareTagName(element.tagName, "IMG")) {
            (element as HTMLImageElement).src = url;
            return;
        }
        if (BrowserCapabilities.isSafari()) {
            (element as SVGImageElement).href.baseVal = url;
            return;
        }
        element.setAttribute("xlink:href", url);
    }

    private setImageStyle(element: ImageElement) {
        const parent = element.parentElement;
        if (parent && parent.children.length == 1 && isNullOrWhiteSpace(parent.innerText)) {
            if (!BrowserCapabilities.supportCssHas()) {
                parent.classList.add(HtmlSettings.BreakInsideAvoid);
            }
            parent.style.removeProperty("width");
            parent.style.removeProperty("height");
        }
    }

    private async prepareImageSize(doc: IHtmlDocument, virtualDocument: Document): Promise<void> {
        injectCssContent(virtualDocument, SVG_STYLE, false, "lhx-svg-style");
        if (this.checkIsOnlyOneImageInDocument(virtualDocument)) {
            injectCssContent(virtualDocument, ONLY_ONE_IMAGE_STYLE, false, "only-one-image");
        }

        const images = collectImageElements(virtualDocument);
        const sizeMap = this.getImageSizeMap(doc);
        const cachedSizes = await this.loadImageSizes(doc);
        if (cachedSizes) {
            for (const item of cachedSizes) {
                if (!isNullOrWhiteSpace(item.url) && item.width > 0) {
                    sizeMap.set(item.url, item);
                }
            }
        }

        const requireEmitProgress = images.length > 100;
        for (let i = 0; i < images.length; i++) {
            if (this.isDisposed) {
                return;
            }
            try {
                const image = images[i];
                if (image.parentElement && compareTagName(image.parentElement.tagName, "SVG")) {
                    image.parentElement.classList.add(SVG_STYLE_CLASS);
                }
                const imageUrl = this.getImageUrl(image);
                let imageSize = imageUrl ? sizeMap.get(imageUrl) : undefined;
                if (!imageSize) {
                    imageSize = await this.prefetchImageSize(doc, image);
                }
                if (imageSize) {
                    this.resetImageStyles(image, imageSize.width, imageSize.height);
                    this.resetInlineImageSize(image);
                }
                if (requireEmitProgress && (i % 10 == 0 || i === images.length - 1)) {
                    this.events.emit(EventNames.ProcessedImageCount, {
                        doc,
                        totalImageCount: images.length,
                        processedImageCount: i === images.length - 1 ? images.length : i,
                    });
                    await yieldToMain();
                }
            } catch (e) {
                this.logger.error(e);
            }
        }
        let imageSizes = Array.from(sizeMap.values()).filter((x) => x.width > 0 && !isNullOrWhiteSpace(x.url));
        if (imageSizes.length > 0) {
            if (cachedSizes && cachedSizes.length > 0) {
                const urls = new Set(cachedSizes.map((x) => x.url));
                const diff = imageSizes.filter((x) => !urls.has(x.url));
                if (diff.length > 0) {
                    //only persist the new image sizes
                    await this.persistImageSizes(doc, diff);
                }
                return;
            }
            //persist all image sizes
            await this.persistImageSizes(doc, imageSizes);
        }
    }

    async loadImageSizes(doc: IDocument): Promise<ImageSizeDescriptor[]> {
        return [];
    }

    async persistImageSizes(doc: IDocument, sizes: ImageSizeDescriptor[]): Promise<void> {
        //do nothing
    }

    private getImageSizeMap(doc: IDocument): Map<string, ImageSizeDescriptor> {
        let sizeMap = this.documentImageSizeMaps.get(doc);
        if (!sizeMap) {
            sizeMap = new Map();
            this.documentImageSizeMaps.set(doc, sizeMap);
        }
        return sizeMap;
    }

    private getImageUrl(image: ImageElement): string {
        const useDataSrc = image.getAttribute("data-preset-preview-url") == "true";
        if (isSvgImageElement(image)) {
            if (useDataSrc) {
                return image.getAttribute("data-src")
                    ?? image.getAttribute("xlink:href")
                    ?? image.getAttribute("href")
                    ?? "";
            }
            return image.getAttribute("xlink:href") ?? image.getAttribute("href") ?? "";
        }
        if (useDataSrc) {
            return image.getAttribute("data-src") ?? "";
        }
        return image.getAttribute("src") ?? "";
    }

    private async prefetchImageSize(doc: IHtmlDocument, image: ImageElement) {
        const imageUrl = this.getImageUrl(image);
        if (isNullOrWhiteSpace(imageUrl)) {
            return undefined;
        }

        const imageWidth = image.getAttribute("data-width");
        if (imageWidth != null) {
            const width = parseNumber(imageWidth, 0);
            const height = parseNumber(image.getAttribute("data-height"), 0);
            return this.addImageDescriptor(doc, imageUrl, width, height);
        }

        const cached = this.getImageSizeMap(doc).get(imageUrl);
        if (cached) {
            return cached;
        }

        let width = 0;
        let height = 0;
        try {
            if (checkIsAbsoluteUrl(imageUrl)) {
                const imageSize = await this.readImageSize(imageUrl);
                width = imageSize.width;
                height = imageSize.height;
            } else {
                const prefix = await doc.fileParser.getFile(imageUrl, doc.url, "uint8array", {
                    startOffset: 0,
                    endOffset: IMAGE_HEADER_PROBE_BYTES,
                });
                const headerSize = prefix?.byteLength ? readImageHeaderSize(prefix) : null;
                if (headerSize) {
                    width = headerSize.width;
                    height = headerSize.height;
                } else {
                    const blob = await doc.fileParser.getFile(imageUrl, doc.url, "blob");
                    const data = blob && blob.size > 0 ? blob : errorImageUrl;
                    try {
                        const imageSize = await this.readImageSize(data);
                        width = imageSize.width;
                        height = imageSize.height;
                    } catch {
                        // keep 0
                    }
                }
            }
        } catch (e) {
            this.logger.error(e);
        }

        return this.addImageDescriptor(doc, imageUrl, width, height);
    }

    /**
     * Header parse first. Full decode only when the bytes are not a JPEG, PNG, GIF, or WebP header.
     */
    private async readImageSize(source: Blob | string): Promise<{ width: number; height: number }> {
        if (typeof source !== "string") {
            const headerSize = await readBlobImageHeaderSize(source);
            if (headerSize) {
                return headerSize;
            }
            return getImageSize(source);
        }
        const fetched = await this.tryFetchImageBlob(source);
        if (fetched) {
            const headerSize = await readBlobImageHeaderSize(fetched);
            if (headerSize) {
                return headerSize;
            }
            try {
                return await getImageSize(fetched);
            } catch (e) {
                this.logger.error(e);
            }
        }
        return getImageSize(source);
    }

    private revokeObjectURL(imageUrl: string, doc?: IDocument) {
        if (!checkIsBlobUrl(imageUrl)) {
            return;
        }
        try {
            URL.revokeObjectURL(imageUrl);
        } catch {
            // ignore
        }
        if (doc) {
            this.removeTrackedBlobUrl(doc, imageUrl);
        }
    }

    private addImageDescriptor(doc: IDocument, imageUrl: string, width: number, height: number): ImageSizeDescriptor {
        const sizeMap = this.getImageSizeMap(doc);
        const descriptor = sizeMap.get(imageUrl) ?? { url: imageUrl, width, height };
        descriptor.url = imageUrl;
        descriptor.width = width;
        descriptor.height = height;
        sizeMap.set(imageUrl, descriptor);
        return descriptor;
    }

    private setWidthAndHeight(image: ImageElement, width: number, height: number) {
        if (width > 0 && height > 0) {
            const imageWidth = parseNumber(image.getAttribute("data-width"), 0, "parseInt");
            if (imageWidth <= 0) {
                image.setAttribute("data-width", `${width}`);
                image.setAttribute("data-height", `${height}`);
            }
        }
    }

    private getColumnMetrics(): { columnWidth: number; columnHeight: number } {
        const metrics = this.rendererViewport.getLayoutMetrics();
        return {
            columnWidth: metrics.columnWidth,
            columnHeight: metrics.columnHeight,
        };
    }

    private resetImageStyles(image: ImageElement, width: number, height: number) {
        if (width <= 0 || height <= 0 || !BrowserCapabilities.supportCssAspectRatio()) {
            return;
        }
        this.setWidthAndHeight(image, width, height);
        const targetElement: HTMLElement | null = isSvgImageElement(image)
            ? image.parentElement
            : image as HTMLElement;
        if (!targetElement) {
            return;
        }
        targetElement.setAttribute("width", `${width}`);
        targetElement.setAttribute("height", `${height}`);
        this.applyFittedImageStyles(targetElement, image, width, height);
    }

    private applyFittedImageStyles(targetElement: HTMLElement, image: ImageElement, width: number, height: number) {
        const isSvgShell = compareTagName(targetElement.tagName, "SVG");
        if (isSvgShell) {
            this.ensureSvgViewBox(targetElement, image, width, height);
        }
        if (this.isOnlyImageInDocument(image)) {
            targetElement.style.setProperty(ContentLayoutCssVariableNames.MaxImageWidthRatio, "1");
        } else {
            targetElement.style.removeProperty(ContentLayoutCssVariableNames.MaxImageWidthRatio);
        }
        applyStyles(targetElement, getImageFitStyles(width, height, !isSvgShell), isSvgShell);
        if (!isSvgShell) {
            return;
        }
        if (image.getAttribute(DISPLAY_BITMAP_ATTR) === "true") {
            this.fitSvgToDisplayBitmap(image);
            this.pinSvgBitmapFrame(targetElement, image);
            return;
        }
        this.restoreSvgUserBox(image);
    }

    private ensureSvgViewBox(svg: Element, image: ImageElement, width: number, height: number) {
        if (!isNullOrWhiteSpace(svg.getAttribute("viewBox"))) {
            return;
        }
        const userWidth = readSvgUserLength(image.getAttribute("width"));
        const userHeight = readSvgUserLength(image.getAttribute("height"));
        const hasUserSize = userWidth > 0 && userHeight > 0;
        const boxWidth = hasUserSize ? userWidth : width;
        const boxHeight = hasUserSize ? userHeight : height;
        if (boxWidth <= 0 || boxHeight <= 0) {
            return;
        }
        svg.setAttribute("viewBox", `0 0 ${boxWidth} ${boxHeight}`);
    }

    private resetImageWidthHeight(image: ImageElement, columnWidth: number, columnHeight: number) {
        applyStyles(image, {
            width: "auto",
            "max-width": `var(${ContentLayoutCssVariableNames.ColumnBoxWidth})`,
            "max-height": `var(${ContentLayoutCssVariableNames.ColumnBoxHeight})`,
        }, true);
        this.resetImageHeight(image, columnWidth, columnHeight, this.htmlOptions.maxImageHeightRatio);
    }

    private async resetImageSize(doc: IDocument) {
        const ownerDocument = doc.getContentContainer()?.ownerDocument;
        if (!ownerDocument || !getDocumentBody(ownerDocument)) {
            return;
        }
        const { columnWidth, columnHeight } = this.getColumnMetrics();
        const onlyImage = this.getOnlyImageInDocument(ownerDocument);
        if (onlyImage) {
            this.handleOnlyOneImageInDocument(onlyImage);
            await this.reloadChangedDisplayBitmaps(doc, [onlyImage]);
            await this.loadSingleImage(doc as IHtmlDocument, onlyImage);
            return;
        }
        const images = collectImageElements(ownerDocument);
        await this.reloadChangedDisplayBitmaps(doc, images);

        if (!BrowserCapabilities.supportCssAspectRatio()) {
            for (const image of images) {
                if (this.isDisposed) {
                    return;
                }
                this.resetImageWidthHeight(image, columnWidth, columnHeight);
                await yieldToMain();
            }
        }

        for (let i = 0; i < Math.min(PRELOAD_IMAGE_COUNT, images.length); i++) {
            if (this.isDisposed) {
                return;
            }
            await this.loadSingleImage(doc as IHtmlDocument, images[i]);
        }
    }

    private resetInlineImageSize(element: ImageElement) {
        const width = parseNumber(element.getAttribute("data-width"), 0);
        const height = parseNumber(element.getAttribute("data-height"), 0);
        if (width <= 0 || height <= 0) {
            return;
        }

        if (height > 200) {
            const hasAdjacentText =
                (element.previousSibling?.nodeType == Node.TEXT_NODE && (element.previousSibling.textContent?.trim()?.length ?? 0) > 0)
                || (element.nextSibling?.nodeType == Node.TEXT_NODE && (element.nextSibling.textContent?.trim()?.length ?? 0) > 0);
            if (!hasAdjacentText) {
                return;
            }
        }
        if (!this.isInlineImage(element)) {
            return;
        }

        const targetElement = compareTagName(element.tagName, "IMG")
            ? (element as HTMLImageElement)
            : element.parentElement;
        if (!targetElement) {
            return;
        }

        applyStyles(element, {
            width: "auto",
            "max-width": "100%",
            height: "1em",
            "margin-block-start": "0",
            "margin-block-end": "0",
        }, true);
        targetElement.style.setProperty("vertical-align", "-0.2em", "important");
        targetElement.setAttribute("data-inline-image", "true");
    }

    private applyOnlyOneImageStyles(ownerDocument: Document) {
        const onlyImage = this.getOnlyImageInDocument(ownerDocument);
        if (!onlyImage) {
            return;
        }
        this.handleOnlyOneImageInDocument(onlyImage);
    }

    private handleOnlyOneImageInDocument(element: ImageElement) {
        const ownerDocument = element.ownerDocument;
        const body = getDocumentBody(ownerDocument);
        if (!body) {
            return;
        }
        injectCssContent(ownerDocument, ONLY_ONE_IMAGE_STYLE, false, "only-one-image");
        body.setAttribute("data-handled-one-image", "true");
        applyStyles(body, {
            display: "flex",
            height: "100%",
            "justify-content": "center",
            "align-items": "center",
        }, true);

        this.clearPercentageSizeAttributes(element);
        const targetElement: HTMLElement = compareTagName(element.parentElement?.tagName, "SVG")
            ? element.parentElement
            : element as HTMLImageElement;
        if (targetElement !== element) {
            this.clearPercentageSizeAttributes(targetElement);
            this.clearForcedImageSize(element as HTMLElement);
        }
        this.clearForcedImageSize(targetElement);
        const { width, height } = this.getImageIntrinsicSize(element);
        if (width > 0 && height > 0) {
            this.applyFittedImageStyles(targetElement, element, width, height);
        }
        if (targetElement.parentElement) {
            targetElement.parentElement.style.textAlign = "center";
        }
    }

    private clearForcedImageSize(element: HTMLElement) {
        element.style.removeProperty("width");
        element.style.removeProperty("max-width");
        element.style.removeProperty("height");
        element.style.removeProperty("max-height");
    }

    private clearPercentageSizeAttributes(element: Element) {
        for (const name of ["width", "height"]) {
            const value = element.getAttribute(name);
            if (value && value.includes("%")) {
                element.removeAttribute(name);
            }
        }
    }

    private resetImageHeight(
        element: ImageElement,
        columnWidth: number,
        columnHeight: number,
        maxImageHeightRatio: number,
        preferRatioNumber?: boolean
    ) {
        const targetElement: HTMLElement | SVGElement | null = isSvgImageElement(element)
            ? element.parentElement
            : element;
        if (!targetElement) {
            return;
        }
        const { width, height } = this.getImageIntrinsicSize(element);
        if (width <= 0 || height <= 0) {
            return;
        }
        this.setWidthAndHeight(element, width, height);
        this.forceSetImageHeight(targetElement, columnWidth, columnHeight, width, height, maxImageHeightRatio, preferRatioNumber);
    }

    private forceSetImageHeight(
        element: HTMLElement | SVGElement,
        columnWidth: number,
        columnHeight: number,
        width: number,
        height: number,
        maxImageHeightRatio: number,
        preferRatioNumber?: boolean
    ) {
        if (BrowserCapabilities.supportCssMinMaxFunction()) {
            const ratio = getImageHeightRatioExpr(maxImageHeightRatio, preferRatioNumber);
            element.style.setProperty("height", getImageForcedHeightCss(width, height, ratio), "important");
            return;
        }
        const actualHeight = this.calcImageHeight(columnWidth, columnHeight, width, height) * maxImageHeightRatio;
        element.style.setProperty("height", actualHeight + "px", "important");
    }

    private calcImageHeight(columnWidth: number, columnHeight: number, width: number, height: number) {
        if (columnHeight >= height && columnWidth >= width) {
            return height;
        }
        const columnRatio = columnWidth / columnHeight;
        const imageRatio = width / height;
        if (columnRatio <= imageRatio) {
            return (columnWidth / width) * height;
        }
        return columnHeight;
    }

    private getImageIntrinsicSize(element: ImageElement): { width: number; height: number } {
        const attrWidth = parseNumber(element.getAttribute("data-width"), 0);
        const attrHeight = parseNumber(element.getAttribute("data-height"), 0);
        if (attrWidth > 0 && attrHeight > 0) {
            return { width: attrWidth, height: attrHeight };
        }
        if (!isSvgImageElement(element)) {
            const image = element as HTMLImageElement;
            if (image.naturalWidth > 0 && image.naturalHeight > 0) {
                return { width: image.naturalWidth, height: image.naturalHeight };
            }
        }
        return { width: 0, height: 0 };
    }

    private hasNonImageText(root: Element): boolean {
        const ownerDocument = root.ownerDocument;
        if (!ownerDocument) {
            return !!root.textContent?.trim();
        }
        const walker = ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let current = walker.nextNode();
        while (current) {
            if (current.textContent?.trim()) {
                return true;
            }
            current = walker.nextNode();
        }
        return false;
    }

    private getOnlyImageInDocument(ownerDocument: Document): ImageElement | undefined {
        const body = getDocumentBody(ownerDocument);
        if (!body) {
            return undefined;
        }
        const images = collectImageElements(body);
        if (images.length != 1) {
            return undefined;
        }
        if (!body.classList.contains("lhx-text-empty") && this.hasNonImageText(body)) {
            return undefined;
        }
        return images[0];
    }

    private checkIsOnlyOneImageInDocument(ownerDocument: Document): boolean {
        return !!this.getOnlyImageInDocument(ownerDocument);
    }

    private isOnlyImageInDocument(image: ImageElement): boolean {
        const ownerDocument = image.ownerDocument;
        if (!ownerDocument) {
            return false;
        }
        return this.getOnlyImageInDocument(ownerDocument) === image;
    }

    private checkIsInlineTag(node: Node) {
        const nodeName = node.nodeName;
        if (isNullOrWhiteSpace(nodeName)) {
            return false;
        }
        const tagName = nodeName.toLowerCase();
        if (tagName == "img" || tagName == "image") {
            return true;
        }
        return this.htmlOptions.htmlInlineTags.indexOf(tagName) >= 0;
    }

    private isInlineImage(element: ImageElement): boolean {
        if (this.hasInlineSiblings(element)) {
            return true;
        }
        let parentElement = element.parentElement;
        let lastElement: Element = element;
        while (parentElement && !compareTagName(parentElement.tagName, "BODY")) {
            if (parentElement.children.length > 1 || (parentElement.children.length == 1 && parentElement.textContent.trim().length > 0)) {
                return this.hasInlineSiblings(lastElement);
            }
            lastElement = parentElement;
            parentElement = parentElement.parentElement;
        }
        return false;
    }

    private findSiblingNodes(element: Element) {
        let previousSiblingNode: Node = element.previousSibling;
        let nextSiblingNode: Node = element.nextSibling;
        while (previousSiblingNode != null) {
            if (!isNullOrWhiteSpace(previousSiblingNode.textContent)) {
                break;
            }
            if (previousSiblingNode.nodeType == Node.ELEMENT_NODE) {
                break;
            }
            previousSiblingNode = previousSiblingNode.previousSibling;
        }
        while (nextSiblingNode != null) {
            if (!isNullOrWhiteSpace(nextSiblingNode.textContent)) {
                break;
            }
            if (nextSiblingNode.nodeType == Node.ELEMENT_NODE) {
                break;
            }
            nextSiblingNode = nextSiblingNode.nextSibling;
        }
        return { previousSiblingNode, nextSiblingNode };
    }

    private hasInlineSiblings(element: Element) {
        const { previousSiblingNode, nextSiblingNode } = this.findSiblingNodes(element);
        if (!previousSiblingNode && !nextSiblingNode) {
            return false;
        }
        if (previousSiblingNode?.nodeType == Node.TEXT_NODE && !isNullOrWhiteSpace(previousSiblingNode.nodeValue)) {
            return true;
        }
        if (nextSiblingNode?.nodeType == Node.TEXT_NODE && !isNullOrWhiteSpace(nextSiblingNode.nodeValue)) {
            return true;
        }
        return (previousSiblingNode && this.checkIsInlineTag(previousSiblingNode))
            || (nextSiblingNode && this.checkIsInlineTag(nextSiblingNode));
    }

    async loadImages(doc: IDocument, visibleElements: Element[]): Promise<void> {
        const htmlDocument = doc as IHtmlDocument;
        if (!htmlDocument || !visibleElements?.length) {
            return;
        }
        for (const element of visibleElements) {
            if (this.isDisposed || !element) {
                return;
            }
            const currentWindow = element.ownerDocument.defaultView;
            if (!currentWindow) {
                continue;
            }
            if (element instanceof currentWindow.window.HTMLImageElement || element instanceof currentWindow.window.SVGImageElement) {
                const originElement = this.queryOriginElement(element.ownerDocument, element);
                if (originElement) {
                    await this.loadSingleImage(htmlDocument, originElement);
                }
                continue;
            }
            const imgs = element.getElementsByTagName("img");
            for (let i = 0; i < imgs.length; i++) {
                await this.loadSingleImage(htmlDocument, imgs[i]);
            }
            const svgHost = this.queryOriginElement(doc.getContentContainer(), element) ?? element;
            const svgImages = (svgHost != element
                ? svgHost.getElementsByTagName("image")
                : element.getElementsByTagName("image")) as HTMLCollectionOf<SVGImageElement>;
            for (let i = 0; i < svgImages.length; i++) {
                await this.loadSingleImage(htmlDocument, svgImages[i]);
            }
        }
    }

    private queryOriginElement(root: ParentNode | null | undefined, element: Element): ImageElement | null {
        const initialNumber = element.getAttribute(ElementInitialNumberName);
        if (!root || isNullOrWhiteSpace(initialNumber)) {
            return element as ImageElement;
        }
        return (root.querySelector(`[${ElementInitialNumberName}='${initialNumber}']`) as ImageElement | null)
            ?? (element as ImageElement);
    }

    private async reloadChangedDisplayBitmaps(doc: IDocument, images: ImageElement[]) {
        for (const image of images) {
            if (this.isDisposed) {
                return;
            }
            if (!this.shouldReloadDisplayBitmap(image)) {
                continue;
            }
            image.removeAttribute("data-load-state");
            await this.loadSingleImage(doc as IHtmlDocument, image);
        }
    }

    private shouldReloadDisplayBitmap(element: ImageElement) {
        const loadState = element.getAttribute("data-load-state");
        if (loadState !== "loaded" && loadState !== "loading") {
            return false;
        }
        const plan = this.planElementDisplay(element);
        if (!plan) {
            return false;
        }
        const recordedEdge = parseNumber(element.getAttribute(DISPLAY_EDGE_ATTR), Number.NaN);
        const wasDownscaled = element.getAttribute(DISPLAY_BITMAP_ATTR) === "true";
        const recordedNeed = element.getAttribute(DISPLAY_NEEDED_ATTR) === "true";
        return shouldReloadDisplayBitmap(recordedEdge, plan.longEdge, wasDownscaled, plan.downscale, recordedNeed);
    }

    private async loadSingleImage(doc: IHtmlDocument, element: ImageElement): Promise<void> {
        if (!element || !doc || this.isDisposed) {
            return;
        }
        const loadState = element.getAttribute("data-load-state");
        if (loadState == "loaded" || loadState == "loading" || loadState == "fail") {
            return;
        }
        const originUrl = this.getImageUrl(element);
        if (isNullOrWhiteSpace(originUrl)) {
            element.setAttribute("data-load-state", "fail");
            return;
        }
        element.setAttribute("data-load-state", "loading");
        const generation = this.bumpDisplayGeneration(element);
        element.onload = () => {
            if (!this.isDisplayGeneration(element, generation)) {
                return;
            }
            element.setAttribute("data-load-state", "loaded");
            this.applyOnlyOneImageStyles(element.ownerDocument);
        };
        element.onerror = () => {
            if (!this.isDisplayGeneration(element, generation)) {
                return;
            }
            element.setAttribute("data-load-state", "fail");
        };

        const imageUrl = await this.resolveLoadUrl(doc, originUrl, element, generation);
        if (imageUrl == null || this.isDisposed || !this.isDisplayGeneration(element, generation)) {
            this.dropHandheldSource(element);
            if (imageUrl) {
                this.pendingDisplayUrls.delete(imageUrl);
                this.revokeObjectURL(imageUrl, doc);
            }
            return;
        }

        const usesDisplayBitmap = this.pendingDisplayUrls.delete(imageUrl);
        this.releaseCurrentImageUrl(doc, element);
        if (usesDisplayBitmap) {
            element.setAttribute(DISPLAY_BITMAP_ATTR, "true");
            element.setAttribute("data-display-url", imageUrl);
            this.fitSvgToDisplayBitmap(element);
        } else {
            this.restoreSvgUserBox(element);
        }
        if (compareTagName(element.tagName, "IMG")) {
            const imgElement = element as HTMLImageElement;
            imgElement.src = imageUrl;
            const ready = await this.waitForImageReady(imgElement);
            if (!this.isDisplayGeneration(element, generation)) {
                this.revokeObjectURL(imageUrl, doc);
                this.forgetDisplayUrl(element, imageUrl);
                return;
            }
            if (!ready) {
                this.dropHandheldSource(element);
                this.revokeObjectURL(imageUrl, doc);
                this.forgetDisplayUrl(element, imageUrl);
                this.retryLoadAfterDecodeFailure(doc, imgElement, originUrl);
                return;
            }
            element.setAttribute("data-load-state", "loaded");
            this.applyOnlyOneImageStyles(element.ownerDocument);
            this.scheduleHandheldDownscale(doc, element, generation, imageUrl);
            return;
        }
        this.setImageSource(element, imageUrl);
        this.applyOnlyOneImageStyles(element.ownerDocument);
        this.scheduleHandheldDownscale(doc, element, generation, imageUrl);
    }

    /**
     * iframe + blob: URLs often reject HTMLImageElement.decode() with EncodingError
     * even when the bitmap is valid and load/onload will succeed. Treat decode
     * failure as fatal only when the image never became usable.
     */
    private waitForImageReady(imgElement: HTMLImageElement): Promise<boolean> {
        if (imgElement.complete) {
            return Promise.resolve(this.isImageUsable(imgElement));
        }
        return new Promise((resolve) => {
            let settled = false;
            const finish = (ok: boolean) => {
                if (settled) {
                    return;
                }
                settled = true;
                imgElement.removeEventListener("load", onLoad);
                imgElement.removeEventListener("error", onError);
                resolve(ok);
            };
            const onLoad = () => finish(true);
            const onError = () => finish(this.isImageUsable(imgElement));
            imgElement.addEventListener("load", onLoad);
            imgElement.addEventListener("error", onError);
            if (typeof imgElement.decode == "function") {
                void imgElement.decode().then(() => finish(true)).catch(() => {
                    if (this.isImageUsable(imgElement)) {
                        finish(true);
                    }
                });
            }
        });
    }

    private isImageUsable(imgElement: HTMLImageElement): boolean {
        return imgElement.complete && imgElement.naturalWidth > 0;
    }

    private retryLoadAfterDecodeFailure(doc: IHtmlDocument, imgElement: HTMLImageElement, originUrl: string) {
        setTimeout(async () => {
            if (this.isDisposed) {
                return;
            }
            try {
                const blob = await doc.fileParser.getFile(originUrl, doc.url, "blob");
                if (this.isDisposed) {
                    return;
                }
                if (blob && blob.size > 0) {
                    const retryUrl = URL.createObjectURL(blob);
                    this.addBlobUrl(doc, retryUrl);
                    this.clearDisplayBitmapMark(imgElement);
                    imgElement.src = retryUrl;
                } else {
                    imgElement.src = errorImageUrl;
                }
            } catch (retryError) {
                this.logger.error(retryError);
                if (!this.isDisposed) {
                    imgElement.src = errorImageUrl;
                }
            }
        }, 500);
    }

    private bumpDisplayGeneration(element: Element) {
        const next = parseNumber(element.getAttribute(DISPLAY_GENERATION_ATTR), 0) + 1;
        element.setAttribute(DISPLAY_GENERATION_ATTR, `${next}`);
        return next;
    }

    private isDisplayGeneration(element: Element, generation: number) {
        return parseNumber(element.getAttribute(DISPLAY_GENERATION_ATTR), 0) === generation;
    }

    private clearDisplayBitmapMark(element: Element) {
        element.removeAttribute(DISPLAY_BITMAP_ATTR);
    }

    private forgetDisplayUrl(element: Element, url: string) {
        this.pendingDisplayUrls.delete(url);
        if (element.getAttribute("data-display-url") === url) {
            element.removeAttribute("data-display-url");
            this.clearDisplayBitmapMark(element);
        }
    }

    private releaseCurrentImageUrl(doc: IHtmlDocument, element: Element) {
        const tracked = element.getAttribute("data-display-url");
        if (tracked) {
            this.revokeObjectURL(tracked, doc);
            element.removeAttribute("data-display-url");
        }
        this.clearDisplayBitmapMark(element);
    }

    private isHandheldDevice() {
        return this.documentsProvider.owner.device.getDeviceType() !== "desktop";
    }

    private rememberHandheldSource(element: ImageElement, generation: number, blob: Blob | null) {
        if (!this.isHandheldDevice()) {
            return;
        }
        this.handheldSourceBlobs.set(element, { generation, blob });
    }

    private dropHandheldSource(element: ImageElement) {
        this.handheldSourceBlobs.delete(element);
    }

    /**
     * Handheld images keep the original bytes on screen.
     * A long edge above 4096 still records a downscale plan so a later layout pass does not reload the same file.
     * @returns whether a background downscale should run
     */
    private noteHandheldDisplayPlan(element: ImageElement) {
        const intrinsic = this.readIntrinsicSize(element);
        const plan = this.planElementDisplay(element);
        if (!intrinsic || !plan) {
            return false;
        }
        const background = Math.max(intrinsic.width, intrinsic.height) > HANDHELD_BACKGROUND_LONG_EDGE && plan.downscale;
        if (background) {
            this.rememberDisplayEdge(element, plan);
            return true;
        }
        element.setAttribute(DISPLAY_EDGE_ATTR, `${plan.longEdge}`);
        element.setAttribute(DISPLAY_WIDTH_ATTR, `${plan.width}`);
        element.setAttribute(DISPLAY_HEIGHT_ATTR, `${plan.height}`);
        element.setAttribute(DISPLAY_NEEDED_ATTR, "false");
        return false;
    }

    private readAssignedImageUrl(element: ImageElement) {
        if (compareTagName(element.tagName, "IMG")) {
            return (element as HTMLImageElement).getAttribute("src") ?? "";
        }
        if (BrowserCapabilities.isSafari()) {
            return (element as SVGImageElement).href?.baseVal ?? "";
        }
        return element.getAttribute("xlink:href") ?? element.getAttribute("href") ?? "";
    }

    private scheduleHandheldDownscale(doc: IHtmlDocument, element: ImageElement, generation: number, sourceUrl: string) {
        if (!this.isHandheldDevice() || element.getAttribute(DISPLAY_BITMAP_ATTR) === "true") {
            this.dropHandheldSource(element);
            return;
        }
        const held = this.handheldSourceBlobs.get(element);
        if (!held || held.generation !== generation) {
            return;
        }
        if (!this.noteHandheldDisplayPlan(element) && this.readIntrinsicSize(element)) {
            this.dropHandheldSource(element);
            return;
        }
        held.sourceUrl = sourceUrl;
        void this.downscaleHugeImageInBackground(doc, element, generation);
    }

    private async downscaleHugeImageInBackground(doc: IHtmlDocument, element: ImageElement, generation: number) {
        const held = this.handheldSourceBlobs.get(element);
        this.dropHandheldSource(element);
        if (!held || held.generation !== generation || this.isDisposed) {
            return;
        }
        try {
            if (!this.isDisplayGeneration(element, generation) || !element.isConnected) {
                return;
            }
            let blob = held.blob;
            let intrinsic = this.readIntrinsicSize(element);
            if (!intrinsic || Math.max(intrinsic.width, intrinsic.height) > HANDHELD_BACKGROUND_LONG_EDGE) {
                if (!blob && held.sourceUrl) {
                    blob = checkIsAbsoluteUrl(held.sourceUrl) || checkIsBlobUrl(held.sourceUrl)
                        ? await this.tryFetchImageBlob(held.sourceUrl)
                        : await doc.fileParser.getFile(held.sourceUrl, doc.url, "blob");
                }
                if (!blob || !this.isDisplayGeneration(element, generation) || !element.isConnected) {
                    return;
                }
                if (!intrinsic) {
                    const header = await readBlobImageHeaderSize(blob);
                    if (header) {
                        this.rememberIntrinsicSize(element, header.width, header.height);
                        intrinsic = this.readIntrinsicSize(element);
                    }
                }
                if (!intrinsic) {
                    const size = await getImageSize(blob);
                    this.rememberIntrinsicSize(element, size.width, size.height);
                    intrinsic = this.readIntrinsicSize(element);
                }
            }
            if (!intrinsic || !this.isDisplayGeneration(element, generation) || !element.isConnected) {
                return;
            }
            if (!this.noteHandheldDisplayPlan(element)) {
                return;
            }
            const plan = this.planElementDisplay(element);
            if (!plan || !blob) {
                return;
            }
            const mime = await this.readBlobMime(blob);
            if (!canDownscaleImageMime(mime) || !this.isDisplayGeneration(element, generation)) {
                element.setAttribute(DISPLAY_NEEDED_ATTR, "false");
                return;
            }
            const displayBlob = await createDownscaledImageBlob(blob, plan, mime, "medium");
            if (!displayBlob || !this.isDisplayGeneration(element, generation) || this.isDisposed || !element.isConnected) {
                return;
            }
            const displayUrl = URL.createObjectURL(displayBlob);
            const sourceUrl = held.sourceUrl ?? "";
            if (!this.isDisplayGeneration(element, generation) || this.isDisposed || !element.isConnected || (sourceUrl && this.readAssignedImageUrl(element) !== sourceUrl)) {
                this.revokeObjectURL(displayUrl, doc);
                return;
            }
            this.addBlobUrl(doc, displayUrl);
            this.rememberDisplayEdge(element, plan);
            element.setAttribute(DISPLAY_BITMAP_ATTR, "true");
            element.setAttribute("data-display-url", displayUrl);
            this.fitSvgToDisplayBitmap(element);
            this.setImageSource(element, displayUrl);
            if (!checkIsBlobUrl(sourceUrl)) {
                return;
            }
            const releaseOriginal = () => {
                if (this.readAssignedImageUrl(element) === displayUrl) {
                    this.revokeObjectURL(sourceUrl, doc);
                }
            };
            if (compareTagName(element.tagName, "IMG")) {
                const imgElement = element as HTMLImageElement;
                if (imgElement.complete && this.readAssignedImageUrl(element) === displayUrl && imgElement.naturalWidth > 0) {
                    releaseOriginal();
                    return;
                }
            }
            element.addEventListener("load", releaseOriginal, { once: true });
        } catch (e) {
            this.logger.error(e);
            if (this.isDisplayGeneration(element, generation)) {
                element.setAttribute(DISPLAY_NEEDED_ATTR, "false");
            }
        }
    }

    private readDevicePixelRatio(element: Element) {
        const ratio = element.ownerDocument?.defaultView?.devicePixelRatio;
        return ratio ?? 1;
    }

    private readFontSize(element: Element) {
        const view = element.ownerDocument?.defaultView;
        const fontSize = view ? parseFloat(view.getComputedStyle(element).fontSize) : Number.NaN;
        return Number.isFinite(fontSize) && fontSize > 0 ? fontSize : 16;
    }

    private readIntrinsicSize(element: ImageElement) {
        const width = parseNumber(element.getAttribute("data-width"), 0);
        const height = parseNumber(element.getAttribute("data-height"), 0);
        if (width <= 0 || height <= 0) {
            return null;
        }
        return { width, height };
    }

    private planElementDisplay(element: ImageElement): DisplayDecodePlan | null {
        const intrinsic = this.readIntrinsicSize(element);
        if (!intrinsic) {
            return null;
        }
        let columnWidth = 0;
        let columnHeight = 0;
        try {
            const metrics = this.getColumnMetrics();
            columnWidth = metrics.columnWidth;
            columnHeight = metrics.columnHeight;
        } catch {
            return null;
        }
        return planDisplayDecode({
            intrinsicWidth: intrinsic.width,
            intrinsicHeight: intrinsic.height,
            columnWidth,
            columnHeight,
            maxImageWidthRatio: this.isOnlyImageInDocument(element) ? 1 : this.htmlOptions.maxImageWidthRatio,
            maxImageHeightRatio: this.htmlOptions.maxImageHeightRatio,
            devicePixelRatio: this.readDevicePixelRatio(element),
            inline: element.getAttribute("data-inline-image") === "true",
            fontSizePx: this.readFontSize(element),
        });
    }

    private async readBlobMime(blob: Blob) {
        const fromType = canonicalImageMime(blob.type || "");
        if (fromType && fromType !== "application/octet-stream" && fromType !== "binary/octet-stream") {
            return fromType;
        }
        try {
            const bytes = new Uint8Array(await blob.slice(0, 64).arrayBuffer());
            return sniffImageMime(bytes);
        } catch {
            return fromType;
        }
    }

    private rememberIntrinsicSize(element: ImageElement, width: number, height: number) {
        if (width <= 0 || height <= 0) {
            return;
        }
        if (parseNumber(element.getAttribute("data-width"), 0) <= 0) {
            element.setAttribute("data-width", `${width}`);
            element.setAttribute("data-height", `${height}`);
        }
    }

    private rememberDisplayEdge(element: Element, plan: DisplayDecodePlan) {
        element.setAttribute(DISPLAY_EDGE_ATTR, `${plan.longEdge}`);
        element.setAttribute(DISPLAY_NEEDED_ATTR, plan.downscale ? "true" : "false");
        element.setAttribute(DISPLAY_WIDTH_ATTR, `${plan.width}`);
        element.setAttribute(DISPLAY_HEIGHT_ATTR, `${plan.height}`);
    }

    private fitSvgToDisplayBitmap(element: ImageElement) {
        if (!isSvgImageElement(element)) {
            return;
        }
        const svg = element.parentElement;
        if (!svg || !compareTagName(svg.tagName, "SVG") || !isSingleImageSvg(svg)) {
            return;
        }
        const bitmapSize = this.readDisplayBitmapSize(element);
        if (!bitmapSize) {
            return;
        }
        const { width, height } = bitmapSize;
        this.rememberSvgUserBox(svg, element);
        element.setAttribute("width", `${width}`);
        element.setAttribute("height", `${height}`);
        this.zeroSvgImageOffset(element, "x", SVG_USER_X_ATTR);
        this.zeroSvgImageOffset(element, "y", SVG_USER_Y_ATTR);
        svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    }

    private pinSvgBitmapFrame(svg: HTMLElement, image: ImageElement) {
        const bitmapSize = this.readDisplayBitmapSize(image);
        if (!bitmapSize) {
            return;
        }
        const frame = this.svgBitmapFrameSize(image, bitmapSize.width, bitmapSize.height);
        svg.setAttribute("width", `${frame.width}`);
        svg.setAttribute("height", `${frame.height}`);
        svg.style.setProperty("width", `${frame.width}px`, "important");
        svg.style.setProperty("height", `${frame.height}px`, "important");
        svg.style.setProperty("max-width", `${frame.width}px`, "important");
        svg.style.setProperty("max-height", `${frame.height}px`, "important");
        svg.style.removeProperty("aspect-ratio");
    }

    private svgBitmapFrameSize(element: ImageElement, bitmapWidth: number, bitmapHeight: number) {
        const devicePixelRatio = clampDevicePixelRatio(this.readDevicePixelRatio(element));
        return {
            width: Math.max(1, Math.round(bitmapWidth / devicePixelRatio)),
            height: Math.max(1, Math.round(bitmapHeight / devicePixelRatio)),
        };
    }

    private readDisplayBitmapSize(element: ImageElement) {
        const width = parseNumber(element.getAttribute(DISPLAY_WIDTH_ATTR), 0);
        const height = parseNumber(element.getAttribute(DISPLAY_HEIGHT_ATTR), 0);
        if (width > 0 && height > 0) {
            return { width, height };
        }
        if (element.getAttribute(DISPLAY_BITMAP_ATTR) !== "true") {
            return null;
        }
        const plan = this.planElementDisplay(element);
        if (!plan?.downscale) {
            return null;
        }
        return { width: plan.width, height: plan.height };
    }

    private rememberSvgUserBox(svg: Element, image: Element) {
        if (!svg.hasAttribute(SVG_USER_VIEWBOX_ATTR)) {
            svg.setAttribute(SVG_USER_VIEWBOX_ATTR, svg.getAttribute("viewBox") ?? "");
        }
        if (!svg.hasAttribute(SVG_SHELL_WIDTH_ATTR)) {
            svg.setAttribute(SVG_SHELL_WIDTH_ATTR, svg.getAttribute("width") ?? "");
            svg.setAttribute(SVG_SHELL_HEIGHT_ATTR, svg.getAttribute("height") ?? "");
        }
        if (!image.hasAttribute(SVG_USER_WIDTH_ATTR)) {
            image.setAttribute(SVG_USER_WIDTH_ATTR, image.getAttribute("width") ?? "");
            image.setAttribute(SVG_USER_HEIGHT_ATTR, image.getAttribute("height") ?? "");
        }
    }

    private zeroSvgImageOffset(image: Element, name: "x" | "y", savedName: string) {
        const value = image.getAttribute(name);
        if (value == null || readSvgUserLength(value) === 0) {
            return;
        }
        if (!image.hasAttribute(savedName)) {
            image.setAttribute(savedName, value);
        }
        image.setAttribute(name, "0");
    }

    private restoreSvgUserBox(element: ImageElement) {
        if (!isSvgImageElement(element)) {
            return;
        }
        const svg = element.parentElement;
        if (!svg || !compareTagName(svg.tagName, "SVG") || !svg.hasAttribute(SVG_USER_VIEWBOX_ATTR)) {
            return;
        }
        const viewBox = svg.getAttribute(SVG_USER_VIEWBOX_ATTR) ?? "";
        if (viewBox) {
            svg.setAttribute("viewBox", viewBox);
        } else {
            svg.removeAttribute("viewBox");
        }
        this.restoreSvgUserLength(element, "width", SVG_USER_WIDTH_ATTR);
        this.restoreSvgUserLength(element, "height", SVG_USER_HEIGHT_ATTR);
        this.restoreSvgUserLength(element, "x", SVG_USER_X_ATTR);
        this.restoreSvgUserLength(element, "y", SVG_USER_Y_ATTR);
        this.restoreSvgUserLength(svg, "width", SVG_SHELL_WIDTH_ATTR);
        this.restoreSvgUserLength(svg, "height", SVG_SHELL_HEIGHT_ATTR);
    }

    private restoreSvgUserLength(element: Element, name: string, savedName: string) {
        if (!element.hasAttribute(savedName)) {
            return;
        }
        const saved = element.getAttribute(savedName) ?? "";
        if (saved) {
            element.setAttribute(name, saved);
            return;
        }
        element.removeAttribute(name);
    }

    private async tryFetchImageBlob(url: string) {
        try {
            const response = await fetch(url);
            if (!response.ok) {
                return null;
            }
            const blob = await response.blob();
            return blob.size > 0 ? blob : null;
        } catch {
            return null;
        }
    }

    /**
     * @returns a display blob URL when the reading bitmap was downscaled, otherwise null.
     * The caller keeps the original URL in that case.
     */
    private async tryCreateDisplayUrl(
        doc: IHtmlDocument,
        blob: Blob,
        element: ImageElement,
        generation: number,
    ): Promise<string | null> {
        if (!this.isDisplayGeneration(element, generation)) {
            return null;
        }
        const mime = await this.readBlobMime(blob);
        if (!this.isDisplayGeneration(element, generation)) {
            return null;
        }
        if (!canDownscaleImageMime(mime)) {
            const kept = this.planElementDisplay(element);
            if (kept) {
                this.rememberDisplayEdge(element, kept);
            }
            return null;
        }
        let intrinsic = this.readIntrinsicSize(element);
        if (!intrinsic) {
            try {
                const size = await getImageSize(blob);
                this.rememberIntrinsicSize(element, size.width, size.height);
                intrinsic = this.readIntrinsicSize(element);
            } catch {
                return null;
            }
        }
        const plan = intrinsic ? this.planElementDisplay(element) : null;
        if (!plan || !this.isDisplayGeneration(element, generation)) {
            return null;
        }
        this.rememberDisplayEdge(element, plan);
        if (!plan.downscale) {
            return null;
        }
        const displayBlob = await createDownscaledImageBlob(blob, plan, mime);
        if (!displayBlob || !this.isDisplayGeneration(element, generation)) {
            if (this.isDisplayGeneration(element, generation)) {
                element.setAttribute(DISPLAY_NEEDED_ATTR, "false");
            }
            return null;
        }
        const displayUrl = URL.createObjectURL(displayBlob);
        if (!this.isDisplayGeneration(element, generation)) {
            this.revokeObjectURL(displayUrl, doc);
            return null;
        }
        this.addBlobUrl(doc, displayUrl);
        this.pendingDisplayUrls.add(displayUrl);
        return displayUrl;
    }

    private async resolveLoadUrl(
        doc: IHtmlDocument,
        originUrl: string,
        element: ImageElement,
        generation: number,
    ): Promise<string | null> {
        if (!this.isDisplayGeneration(element, generation)) {
            return null;
        }
        if (checkIsAbsoluteUrl(originUrl)) {
            if (this.isHandheldDevice()) {
                this.rememberHandheldSource(element, generation, null);
                this.noteHandheldDisplayPlan(element);
                return originUrl;
            }
            const fetched = await this.tryFetchImageBlob(originUrl);
            if (fetched && this.isDisplayGeneration(element, generation)) {
                const displayUrl = await this.tryCreateDisplayUrl(doc, fetched, element, generation);
                if (displayUrl) {
                    return displayUrl;
                }
            }
            return this.isDisplayGeneration(element, generation) ? originUrl : null;
        }
        const blob = await doc.fileParser.getFile(originUrl, doc.url, "blob");
        if (!this.isDisplayGeneration(element, generation)) {
            return null;
        }
        if (!blob || blob.size <= 0) {
            return errorImageUrl;
        }
        const mime = await this.readBlobMime(blob);
        if (mime === "image/svg+xml") {
            return await this.resolveSvgBlobUrl(doc, blob, element, generation);
        }
        if (this.isHandheldDevice()) {
            this.rememberHandheldSource(element, generation, blob);
            this.noteHandheldDisplayPlan(element);
            const blobUrl = URL.createObjectURL(blob);
            this.addBlobUrl(doc, blobUrl);
            return blobUrl;
        }
        const displayUrl = await this.tryCreateDisplayUrl(doc, blob, element, generation);
        if (displayUrl) {
            return displayUrl;
        }
        if (!this.isDisplayGeneration(element, generation)) {
            return null;
        }
        const blobUrl = URL.createObjectURL(blob);
        this.addBlobUrl(doc, blobUrl);
        return blobUrl;
    }

    private async resolveSvgBlobUrl(doc: IHtmlDocument, blob: Blob, element: ImageElement, generation: number): Promise<string | null> {
        const svgXml = convertArrayBufferToString(await blob.arrayBuffer());
        const svgDoc = getFormatDocument(svgXml);
        const svgImage = svgDoc.querySelector("image");
        if (!svgImage) {
            return "data:image/svg+xml," + encodeURIComponent(svgXml);
        }
        const nestedUrl = svgImage.getAttribute("xlink:href") ?? svgImage.getAttribute("href") ?? "";
        if (isNullOrWhiteSpace(nestedUrl)) {
            return "data:image/svg+xml," + encodeURIComponent(svgXml);
        }

        let sizeSource: ImageBitmapSource | string = nestedUrl;
        let nestedBlob: Blob | null = null;
        let resolvedUrl = nestedUrl;
        if (!checkIsAbsoluteUrl(nestedUrl)) {
            const loaded = await doc.fileParser.getFile(nestedUrl, doc.url, "blob");
            if (!loaded || loaded.size <= 0) {
                return errorImageUrl;
            }
            nestedBlob = loaded;
            sizeSource = loaded;
        } else {
            nestedBlob = await this.tryFetchImageBlob(nestedUrl);
            if (nestedBlob) {
                sizeSource = nestedBlob;
            }
        }

        try {
            const imageSize = await getImageSize(sizeSource);
            element.setAttribute("data-width", imageSize.width.toString());
            element.setAttribute("data-height", imageSize.height.toString());
            const { columnWidth, columnHeight } = this.getColumnMetrics();
            this.forceSetImageHeight(
                element as HTMLElement,
                columnWidth,
                columnHeight,
                imageSize.width,
                imageSize.height,
                this.htmlOptions.maxImageHeightRatio
            );
        } catch (e) {
            this.logger.error(e);
        }

        if (this.isHandheldDevice()) {
            this.rememberHandheldSource(element, generation, nestedBlob);
            this.noteHandheldDisplayPlan(element);
        } else if (nestedBlob && this.isDisplayGeneration(element, generation)) {
            const displayUrl = await this.tryCreateDisplayUrl(doc, nestedBlob, element, generation);
            if (displayUrl) {
                return displayUrl;
            }
        }
        if (!this.isDisplayGeneration(element, generation)) {
            return null;
        }
        if (nestedBlob && !checkIsAbsoluteUrl(nestedUrl)) {
            resolvedUrl = URL.createObjectURL(nestedBlob);
            this.addBlobUrl(doc, resolvedUrl);
        }
        return resolvedUrl;
    }

    async dispose(): Promise<void> {
        this.isDisposed = true;
        this.delayLoadOnImageElementsVisible.cancel();
        this.delayResetAllImageSize.cancel();
        this.unbindEvents();
        this.documentImageSizeMaps.clear();
        for (const doc of [...this.blobUrls.keys()]) {
            this.revokeDocumentBlobUrls(doc);
        }
        this.blobUrls.clear();
        this.pendingDisplayUrls.clear();
    }
}
