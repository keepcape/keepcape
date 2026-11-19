import { getAllWindows } from '@tauri-apps/api/window'

const POPUP_LABEL_PREFIX = 'app-popup-'

/** Close in-app popups created by window.open. Script close does not destroy them. */
export const closeAppPopups = async () => {
  const windows = await getAllWindows()
  await Promise.all(
    windows
      .filter((item) => item.label.startsWith(POPUP_LABEL_PREFIX))
      .map((item) => item.close().catch(() => undefined)),
  )
}

/** Try the opener handle, then close every app-popup window. */
export const closeOwnedPopup = (target?: Window | null) => {
  try {
    target?.close()
  } catch {
    // The opener handle can already be gone after the page navigates.
  }
  void closeAppPopups()
}
