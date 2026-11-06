import type { IFontLoader } from '@foxycape/core/kernal'
import { WebAppHost } from '@/WebAppHost'
import type { FontLoaderDependencies } from '@/services/font/FontLoader'
import { ExtensionFontLoader } from './ExtensionFontLoader'

export class ExtensionAppHost extends WebAppHost {
  /**
   * MV3 extension pages only allow `script-src 'self'`. Vite `?worker&inline`
   * builds a blob/data URL worker, which Edge/Chrome block. Load the worker
   * from the packaged extension file instead.
   */
  protected override async createGlobalWorker() {
    const { GlobalWorker } = await import('@/workers')
    const WorkerCtor = (await import('@/workers/global.worker.ts?worker')).default
    return new GlobalWorker(new WorkerCtor())
  }

  protected override async createOpfsWorker() {
    const { OPFSWorker } = await import('@/fileVisitor')
    const WorkerCtor = (await import('@/fileVisitor/opfs.worker.ts?worker')).default
    return new OPFSWorker(new WorkerCtor())
  }

  protected override createFontLoader(dependencies: FontLoaderDependencies): IFontLoader {
    return new ExtensionFontLoader(dependencies)
  }
}
