import { getViteAssetBaseUrl } from "./config/assetBase";
import { AppHost } from "./AppHost";

export class WebAppHost extends AppHost {
    protected override async getBaseUrl() {
        const assetBase = getViteAssetBaseUrl();
        if (assetBase) {
            return assetBase;
        }
        const { getAbsoluteDir, getCurrentBaseUrl } = await import("@foxycape/core/kernal/common/url");
        return getCurrentBaseUrl() + getAbsoluteDir(window.location.href);
    }

    /**
     * Web builds are often served from a CDN. A separate worker file would be a
     * cross-origin request; Vite `?worker&inline` turns it into a blob URL.
     */
    protected override async createGlobalWorker() {
        const { GlobalWorker } = await import("./workers");
        const WorkerCtor = (await import("./workers/global.worker.ts?worker&inline")).default;
        return new GlobalWorker(new WorkerCtor());
    }

    /**
     * Same CDN constraint as {@link createGlobalWorker}: inline the OPFS worker
     * so it loads as a blob URL instead of a cross-origin worker script.
     */
    protected override async createOpfsWorker() {
        const { OPFSWorker } = await import("./fileVisitor");
        const WorkerCtor = (await import("./fileVisitor/opfs.worker.ts?worker&inline")).default;
        return new OPFSWorker(new WorkerCtor());
    }
}
