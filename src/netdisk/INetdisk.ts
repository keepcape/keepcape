export type NetdiskListInput = {
  folderId?: string
  keyword?: string
  cursor?: string
  signal?: AbortSignal
}

export type NetdiskEntry = {
  id: string
  name: string
  isFolder: boolean
  size: number
  modifiedAt: string
  location?: string
  fsId?: string
  author?: string
  coverUrl?: string
  downloadUrl?: string
  extension?: string
}

export type NetdiskPage = {
  entries: NetdiskEntry[]
  nextCursor?: string
  searchTemplate?: string
  searchDescriptorUrl?: string
}

export type NetdiskMaterial = {
  simpleId: string
  handle: string
  fileName: string
  extension: string
  size: number
  customFileId: string
}

export type NetdiskConnectResult = 'ready' | 'need-login' | 'auth-failed' | 'not-supported'

export interface INetdisk {
  readonly id: 'baidu' | 'dropbox' | 'onedrive' | 'opds'
  connect?: (force?: boolean) => Promise<NetdiskConnectResult>
  list: (input: NetdiskListInput) => Promise<NetdiskPage>
  resolveDownload?: (entry: NetdiskEntry) => Promise<{ url: string; fileName: string; size: number }>
  materialize?: (entry: NetdiskEntry) => Promise<NetdiskMaterial>
}
