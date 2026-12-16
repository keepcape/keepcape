import type { IFontLoader } from '@foxycape/core/kernal'
import type { IOPFSWorker } from '@/fileVisitor'
import type { IGlobalWorker } from '@/workers'
import { WebAppHost } from '@/WebAppHost'
import type { FontLoaderDependencies } from '@/services/font/FontLoader'
import { ExtensionFontLoader } from './ExtensionFontLoader'

export class ExtensionAppHost extends WebAppHost {
  private extensionGlobalWorker?: IGlobalWorker
  private extensionOpfsWorker?: IOPFSWorker
  /**
   * MV3 extension pages only allow `script-src 'self'`. Vite `?worker&inline`
   * builds a blob/data URL worker, which Edge/Chrome block. Load the worker
   * from the packaged extension file instead.
   */
  protected override async getGlobalWorker() {
    if (!this.extensionGlobalWorker) {
      const { GlobalWorker } = await import('@/workers')
      const WorkerCtor = (await import('@/workers/global.worker.ts?worker')).default
      this.extensionGlobalWorker = new GlobalWorker(new WorkerCtor())
    }
    return this.extensionGlobalWorker
  }

  protected override async getOpfsWorker() {
    if (!this.extensionOpfsWorker) {
      const { OPFSWorker } = await import('@/fileVisitor')
      const WorkerCtor = (await import('@/fileVisitor/opfs.worker.ts?worker')).default
      this.extensionOpfsWorker = new OPFSWorker(new WorkerCtor())
    }
    return this.extensionOpfsWorker
  }

  protected override createFontLoader(dependencies: FontLoaderDependencies): IFontLoader {
    return new ExtensionFontLoader(dependencies)
  }
}
