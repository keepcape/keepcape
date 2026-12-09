import type { FilePackage } from '@foxycape/core/kernal'

export interface IFilePackageProvider {
  get(resourceId: string, force?: boolean): Promise<FilePackage | undefined>
}
