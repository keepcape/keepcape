import { App as CapacitorApp } from '@capacitor/app'
import {
  AndroidViewStyle,
  DefaultSystemBrowserOptions,
  InAppBrowser,
} from '@capacitor/inappbrowser'
import {
  GOOGLE_DRIVE_PICKER_URL,
  googleDriveOnePickLocation,
  readGoogleDriveOnePickResult,
  type GoogleDriveOnePickResult,
} from '@/bookshelf/google-drive/googleDriveCallback'

const resumeGraceMs = 1200

/**
 * Opens Google's own authorization page, which hosts the Drive picker.
 * The hosted keepcape page only forwards code and picked_file_ids back into the app.
 */
export const pickGoogleDriveInSystemBrowser = (input: { clientId: string; mimeTypes: string }) => {
  const clientId = input.clientId.trim()
  if (!clientId) {
    return Promise.reject(new Error('Google Drive is not configured'))
  }
  const state = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`
  return new Promise<GoogleDriveOnePickResult | null>((resolve, reject) => {
    let settled = false
    let resumeTimer: number | undefined
    const handles: { remove: () => Promise<void> }[] = []
    const cleanup = () => {
      if (resumeTimer != null) {
        window.clearTimeout(resumeTimer)
        resumeTimer = undefined
      }
      for (const handle of handles) {
        void handle.remove()
      }
      handles.length = 0
    }
    const finish = (result: GoogleDriveOnePickResult | null) => {
      if (settled) {
        return
      }
      settled = true
      cleanup()
      void InAppBrowser.close().catch(() => undefined)
      resolve(result)
    }
    const scheduleCancel = () => {
      if (resumeTimer != null) {
        window.clearTimeout(resumeTimer)
      }
      resumeTimer = window.setTimeout(() => finish(null), resumeGraceMs)
    }
    void (async () => {
      try {
        handles.push(
          await CapacitorApp.addListener('appUrlOpen', (event) => {
            const parsed = readGoogleDriveOnePickResult(event.url ?? '')
            if (!parsed || parsed.state !== state) {
              return
            }
            finish(parsed.cancelled ? null : parsed)
          }),
        )
        handles.push(await InAppBrowser.addListener('browserClosed', () => scheduleCancel()))
        await InAppBrowser.openInSystemBrowser({
          url: googleDriveOnePickLocation({
            clientId,
            redirectUri: GOOGLE_DRIVE_PICKER_URL,
            state,
            mimeTypes: input.mimeTypes,
          }),
          options: {
            ...DefaultSystemBrowserOptions,
            android: {
              ...DefaultSystemBrowserOptions.android,
              viewStyle: AndroidViewStyle.FULL_SCREEN,
            },
          },
        })
        handles.push(await CapacitorApp.addListener('resume', () => scheduleCancel()))
      } catch (error) {
        if (settled) {
          return
        }
        settled = true
        cleanup()
        reject(error)
      }
    })()
  })
}
