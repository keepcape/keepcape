import { computeUniqueId } from '@foxycape/core/kernal/common/uuid'
import { getHandleFileName, type FileHandle } from '@/fileVisitor'
import type { FileImportOptions, FileImportResult, IFileImporter } from './IFileImporter'

/**
 * Reserved for cloud-drive imports that only have a URL at import time.
 * simpleId is XXH64 of the link; resourceId is filled in after the file stream is available.
 */
export class CloudUrlFileImporter implements IFileImporter {
  importFile = async (source: FileHandle, options?: FileImportOptions): Promise<FileImportResult> => {
    const url = typeof source === 'string' ? source : getHandleFileName(source)
    const simpleId = computeUniqueId(url)
    return {
      simpleId,
      size: 0,
      handle: source,
      opfs: false,
      fileName: options?.fileName || getHandleFileName(source),
    }
  }

  identifyFile = async (source: FileHandle, options?: FileImportOptions) => {
    const imported = await this.importFile(source, options)
    return {
      simpleId: imported.simpleId,
      size: imported.size,
      fileName: imported.fileName,
    }
  }
}
