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

const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file'

export const splitGoogleDrivePickedIds = (value: string) =>
  value
    .split(',')
    .map((id) => id.trim())
    .filter((id) => id.length > 0)

/** Google's mobile picker. The page at redirectUri only forwards the result back into the app. */
export const googleDriveOnePickLocation = (input: {
  clientId: string
  redirectUri: string
  state: string
  mimeTypes: string
}) => {
  const params = new URLSearchParams()
  params.set('client_id', input.clientId)
  params.set('redirect_uri', input.redirectUri)
  params.set('response_type', 'code')
  params.set('scope', DRIVE_FILE_SCOPE)
  params.set('access_type', 'offline')
  params.set('prompt', 'consent')
  params.set('trigger_onepick', 'true')
  params.set('allow_multiple', 'true')
  params.set('state', input.state)
  if (input.mimeTypes.trim()) {
    params.set('mimetypes', input.mimeTypes)
  }
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`
}

export const isGoogleDriveOnePickRedirect = (search: string) => {
  const params = new URLSearchParams(search.replace(/^\?/, ''))
  return params.has('code') || params.has('error') || params.has('picked_file_ids')
}

/** Hands Google's redirect query to the app. The hosted page does not keep the authorization code. */
export const googleDriveOnePickAppReturn = (search: string) => {
  const incoming = new URLSearchParams(search.replace(/^\?/, ''))
  const params = new URLSearchParams()
  const state = incoming.get('state')?.trim() ?? ''
  const error = incoming.get('error')?.trim() ?? ''
  const code = incoming.get('code')?.trim() ?? ''
  const picked = incoming.get('picked_file_ids')?.trim() ?? ''
  if (state) {
    params.set('state', state)
  }
  if (error) {
    params.set('error', error)
  }
  if (code) {
    params.set('code', code)
  }
  if (picked) {
    params.set('picked_file_ids', picked)
  }
  return `${GOOGLE_DRIVE_CALLBACK_PREFIX}?${params.toString()}`
}

export type GoogleDriveOnePickResult = {
  state: string
  code: string
  ids: string[]
  cancelled: boolean
}

export const readGoogleDriveOnePickResult = (url: string): GoogleDriveOnePickResult | undefined => {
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
  if (!state) {
    return undefined
  }
  const error = parsed.searchParams.get('error')?.trim() ?? ''
  if (error) {
    return { state, code: '', ids: [], cancelled: true }
  }
  return {
    state,
    code: parsed.searchParams.get('code')?.trim() ?? '',
    ids: splitGoogleDrivePickedIds(parsed.searchParams.get('picked_file_ids') ?? ''),
    cancelled: false,
  }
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
