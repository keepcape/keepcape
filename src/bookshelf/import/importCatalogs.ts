import { googleDriveImportEntry } from '../google-drive/catalog'
import { oneDrivePersonalImportEntry } from '../onedrive/catalog'
import { dropboxImportEntry } from '../dropbox/catalog'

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
  // {
  //   id: 'baidu',
  //   titleKey: 'bookshelf.importCloudBaidu',
  //   titleFallback: 'Baidu Netdisk',
  //   descriptionKey: 'bookshelf.importCloudBaiduHint',
  //   descriptionFallback: 'Choose books stored in Baidu Netdisk',
  // },
]

export { opdsImportEntries } from '../opds/catalog'
