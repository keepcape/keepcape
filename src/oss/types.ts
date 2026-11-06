export type FileType = 'cover' | 'content' | 'attachment' | 'share' | 'avatar' | (string & {})

export type UploadResultData = Record<string, unknown> & {
  fileUrl?: string
  fileCdnUrl?: string
  width?: number
  height?: number
  fileToken?: string
  clientResourceId?: string
  resourceId?: number
  currentFileLength?: number
}

export type UploadResult = {
  success: boolean
  description?: string
  code?: number
  data?: UploadResultData
}

export const OSS_STORAGE_FULL_CODE = 301
