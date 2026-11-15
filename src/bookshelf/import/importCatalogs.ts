import type { OauthPlatform } from '@/user/types'
import { googleDriveImportEntry, googleDriveImportId } from '../google-drive/catalog'
import {
  oneDriveAccount,
  oneDrivePersonalImportEntry,
  oneDrivePersonalImportId,
} from '../onedrive/catalog'
import { dropboxImportEntry, dropboxImportId } from '../dropbox/catalog'
import { baiduImportEntry, baiduImportId } from '../baidu/catalog'

export type ImportCatalogEntry = {
  id: string
  titleKey: string
  titleFallback: string
  descriptionKey: string
  descriptionFallback: string
}

export const cloudImportEntries: ImportCatalogEntry[] = [
  googleDriveImportEntry,
  oneDrivePersonalImportEntry,
  // {
  //   id: 'onedrive-work',
  //   titleKey: 'bookshelf.importCloudOneDriveWork',
  //   titleFallback: 'OneDrive (work or school)',
  //   descriptionKey: 'bookshelf.importCloudOneDriveWorkHint',
  //   descriptionFallback: 'Choose books stored in work or school OneDrive',
  // },
  dropboxImportEntry,
  baiduImportEntry,
]

/** Device credential key for a cloud import row. Absent when the row is not a netdisk. */
export const cloudImportPlatform = (id: string): OauthPlatform | undefined => {
  if (id === googleDriveImportId) {
    return 'google'
  }
  if (id === dropboxImportId) {
    return 'dropbox'
  }
  if (id === oneDrivePersonalImportId) {
    return oneDriveAccount('personal').platform
  }
  if (id === baiduImportId) {
    return 'baidu'
  }
  return undefined
}

export { opdsImportEntries } from '../opds/catalog'
