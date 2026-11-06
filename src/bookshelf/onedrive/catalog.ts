export type OneDriveAccountKind = 'personal' | 'work'

export const oneDriveIconPath = 'images/onedrive-64x64.png'

export const oneDrivePersonalImportId = 'onedrive-personal'

export const oneDrivePersonalImportEntry = {
  id: oneDrivePersonalImportId,
  titleKey: 'bookshelf.importCloudOneDrivePersonal',
  titleFallback: 'OneDrive (personal)',
  descriptionKey: 'bookshelf.importCloudOneDrivePersonalHint',
  descriptionFallback: 'Choose books stored in personal OneDrive',
}

type PersonalOneDriveAccount = {
  kind: 'personal'
  supported: true
  platform: 'microsoft'
  oauthName: 'Microsoft'
  shelfSource: 'onedrive'
  importId: typeof oneDrivePersonalImportId
}

type WorkOneDriveAccount = {
  kind: 'work'
  supported: false
  platform: 'microsoftwork'
  oauthName: 'MicrosoftWork'
  importId: 'onedrive-work'
}

export type OneDriveAccount = PersonalOneDriveAccount | WorkOneDriveAccount

export function oneDriveAccount(kind: 'personal'): PersonalOneDriveAccount
export function oneDriveAccount(kind: 'work'): WorkOneDriveAccount
export function oneDriveAccount(kind: OneDriveAccountKind): OneDriveAccount
export function oneDriveAccount(kind: OneDriveAccountKind): OneDriveAccount {
  if (kind === 'personal') {
    return {
      kind: 'personal',
      supported: true,
      platform: 'microsoft',
      oauthName: 'Microsoft',
      shelfSource: 'onedrive',
      importId: oneDrivePersonalImportId,
    }
  }
  return {
    kind: 'work',
    supported: false,
    platform: 'microsoftwork',
    oauthName: 'MicrosoftWork',
    importId: 'onedrive-work',
  }
}

export const oneDriveKindForSource = (source: string | undefined): OneDriveAccountKind | undefined => {
  if (source === oneDriveAccount('personal').shelfSource) {
    return 'personal'
  }
  return undefined
}
