import type { IOssUploader } from '@/oss'
import type { IObjectBackend } from './IObjectBackend'

const officialJsonMessage =
  'Official row JSON uses the synchronizer protocol, not the object backend.'

/**
 * Official drive: binaries go through {@link IOssUploader}.
 * Row JSON stays on `/reader/synchronizer/getputurls`.
 */
export class OfficialObjectBackend implements IObjectBackend {
  readonly kind = 'official' as const
  readonly storesRowJson = false

  constructor(private readonly oss: IOssUploader) {}

  putJson = async () => {
    throw new Error(officialJsonMessage)
  }

  getJson = async () => {
    throw new Error(officialJsonMessage)
  }

  deleteJson = async () => {
    throw new Error(officialJsonMessage)
  }

  uploadFile: IObjectBackend['uploadFile'] = (fileName, data, fileType, options, localId) =>
    this.oss.upload(fileName, data, fileType, options, localId)

  exists: IObjectBackend['exists'] = (key, timeout) => this.oss.exists(key, timeout)

  revokeContent: NonNullable<IObjectBackend['revokeContent']> = (remoteResourceIds) =>
    this.oss.revokeContent(remoteResourceIds)
}
