export const GOOGLE_DRIVE_PICKER_URL = 'https://reader.keepcape.com/google-drive-picker'

const GOOGLE_DRIVE_CALLBACK_PREFIX = 'keepcape-app://google-drive'

export type GoogleDriveCallbackFile = {
  id?: string
  name?: string
  sizeBytes?: number | string
}

export const googleDrivePickerLocation = (accessToken: string, state: string) => {
  const hash = new URLSearchParams()
  hash.set('token', accessToken)
  hash.set('state', state)
  return `${GOOGLE_DRIVE_PICKER_URL}#${hash.toString()}`
}

export const googleDriveCallbackLocation = (state: string, files: GoogleDriveCallbackFile[]) => {
  const params = new URLSearchParams()
  params.set('state', state)
  params.set('files', JSON.stringify(files))
  return `${GOOGLE_DRIVE_CALLBACK_PREFIX}?${params.toString()}`
}

export const readGoogleDrivePickerHash = () => {
  const params = new URLSearchParams((globalThis.location?.hash ?? '').replace(/^#/, ''))
  return {
    token: params.get('token')?.trim() ?? '',
    state: params.get('state')?.trim() ?? '',
  }
}

export const readGoogleDriveCallback = (
  url: string,
): { state: string; files: GoogleDriveCallbackFile[] } | undefined => {
  let parsed: URL
  try {
    parsed = new URL(url.trim())
  } catch {
    return undefined
  }
  if (parsed.protocol !== 'keepcape-app:' || parsed.hostname !== 'google-drive') {
    return undefined
  }
  const state = parsed.searchParams.get('state')?.trim() ?? ''
  const rawFiles = parsed.searchParams.get('files')
  if (!state || rawFiles == null) {
    return undefined
  }
  try {
    const files = JSON.parse(rawFiles) as GoogleDriveCallbackFile[]
    if (!Array.isArray(files)) {
      return undefined
    }
    return { state, files }
  } catch {
    return undefined
  }
}
