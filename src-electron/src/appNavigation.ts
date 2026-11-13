/** Main-window document navigations that stay inside the desktop app. */
export const isAppDocumentUrl = (url: string, devServerUrl?: string) => {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return false
  }
  if (parsed.protocol === 'keepcape:') {
    return true
  }
  if (!devServerUrl) {
    return false
  }
  try {
    return parsed.origin === new URL(devServerUrl).origin
  } catch {
    return false
  }
}
