import { App as CapacitorApp } from '@capacitor/app'
import {
  AndroidViewStyle,
  DefaultSystemBrowserOptions,
  InAppBrowser,
} from '@capacitor/inappbrowser'
import {
  googleDrivePickerLocation,
  readGoogleDriveCallback,
  type GoogleDriveCallbackFile,
} from '@/bookshelf/google-drive/googleDriveCallback'

const resumeGraceMs = 1200

export const pickGoogleDriveInSystemBrowser = (accessToken: string) => {
  const state = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`
  return new Promise<GoogleDriveCallbackFile[] | null>((resolve, reject) => {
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
    const finish = (files: GoogleDriveCallbackFile[] | null) => {
      if (settled) {
        return
      }
      settled = true
      cleanup()
      void InAppBrowser.close().catch(() => undefined)
      resolve(files)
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
            const parsed = readGoogleDriveCallback(event.url ?? '')
            if (!parsed || parsed.state !== state) {
              return
            }
            finish(parsed.files)
          }),
        )
        handles.push(await InAppBrowser.addListener('browserClosed', () => scheduleCancel()))
        // Custom Tabs / SFSafariViewController. Google Picker rejects an embedded WebView.
        await InAppBrowser.openInSystemBrowser({
          url: googleDrivePickerLocation(accessToken, state),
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
