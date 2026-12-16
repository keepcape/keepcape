import type { IGlobalWorker } from "./workers";
import type { IOPFSWorker } from "./fileVisitor";
import { getViteAssetBaseUrl } from "./config/assetBase";
import { AppHost } from "./AppHost";

export class WebAppHost extends AppHost {
    private webGlobalWorker?: IGlobalWorker;
    private webOpfsWorker?: IOPFSWorker;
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
    protected override async getGlobalWorker() {
        if (!this.webGlobalWorker) {
            const { GlobalWorker } = await import("./workers");
            const WorkerCtor = (await import("./workers/global.worker.ts?worker&inline")).default;
            this.webGlobalWorker = new GlobalWorker(new WorkerCtor());
        }
        return this.webGlobalWorker;
    }

    /**
     * Same CDN constraint as {@link getGlobalWorker}: inline the OPFS worker
     * so it loads as a blob URL instead of a cross-origin worker script.
     */
    protected override async getOpfsWorker() {
        if (!this.webOpfsWorker) {
            const { OPFSWorker } = await import("./fileVisitor");
            const WorkerCtor = (await import("./fileVisitor/opfs.worker.ts?worker&inline")).default;
            this.webOpfsWorker = new OPFSWorker(new WorkerCtor());
        }
        return this.webOpfsWorker;
    }
}
