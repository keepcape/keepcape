import { BrowserWindow } from 'electron'
import { readGoogleDriveCallback, type GoogleDriveCallbackFile } from '@/bookshelf/google-drive/googleDriveCallback'

const pickerWindows = new Set<BrowserWindow>()
const pickerResults = new WeakMap<BrowserWindow, (url: string) => void>()
let expectPickerWindow = false

const rememberPickerWindow = (win: BrowserWindow) => {
  pickerWindows.add(win)
  win.on('closed', () => {
    pickerWindows.delete(win)
  })
}

const callbackOwner = (win: BrowserWindow) => {
  let current = win
  while (true) {
    const parent = current.getParentWindow()
    if (!parent || !pickerWindows.has(parent)) {
      return current
    }
    current = parent
  }
}

const deliverPickerCallback = (win: BrowserWindow, url: string) => {
  pickerResults.get(callbackOwner(win))?.(url)
}

type NavigationDetails = {
  preventDefault: () => void
  url: string
}

/** Keep Google pages inside this window. The app-wide handler would send them to the system browser. */
const attachPickerShell = (win: BrowserWindow) => {
  win.webContents.setWindowOpenHandler((details) => {
    if (details.url.toLowerCase().startsWith('keepcape-app:')) {
      deliverPickerCallback(win, details.url)
      return { action: 'deny' }
    }
    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        parent: win,
        autoHideMenuBar: true,
        webPreferences: {
          nodeIntegration: false,
          contextIsolation: true,
          sandbox: true,
          backgroundThrottling: false,
        },
      },
    }
  })
  const takeCallback = (details: NavigationDetails) => {
    if (!details.url.toLowerCase().startsWith('keepcape-app:')) {
      return
    }
    details.preventDefault()
    deliverPickerCallback(win, details.url)
  }
  win.webContents.on('will-navigate', takeCallback)
  win.webContents.on('will-redirect', takeCallback)
}

/** True when the next BrowserWindow is the Drive picker or a popup it opened. */
export const claimGoogleDrivePickerWindow = (win: BrowserWindow) => {
  if (expectPickerWindow) {
    expectPickerWindow = false
    rememberPickerWindow(win)
    attachPickerShell(win)
    return true
  }
  const parent = win.getParentWindow()
  if (parent && pickerWindows.has(parent)) {
    rememberPickerWindow(win)
    attachPickerShell(win)
    return true
  }
  return false
}

/**
 * Hosted picker page in its own window. Google's picker must not load in the app window:
 * that origin is not http, and the picker replaces the page.
 */
export const openGoogleDrivePickerWindow = (parent: BrowserWindow, url: string, state: string) => {
  expectPickerWindow = true
  const parentBounds = parent.getBounds()
  const width = Math.min(960, Math.max(720, Math.round(parentBounds.width * 0.7)))
  const height = Math.min(820, Math.max(640, Math.round(parentBounds.height * 0.75)))
  let picker: BrowserWindow
  try {
    picker = new BrowserWindow({
      parent,
      width,
      height,
      x: Math.round(parentBounds.x + (parentBounds.width - width) / 2),
      y: Math.round(parentBounds.y + (parentBounds.height - height) / 2),
      autoHideMenuBar: true,
      title: 'Google Drive',
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        backgroundThrottling: false,
      },
    })
  } catch (error) {
    expectPickerWindow = false
    throw error
  }
  if (expectPickerWindow) {
    expectPickerWindow = false
    rememberPickerWindow(picker)
    attachPickerShell(picker)
  }

  const bringMainWindowForward = () => {
    if (parent.isDestroyed()) {
      return
    }
    if (parent.isMinimized()) {
      parent.restore()
    }
    parent.show()
    if (process.platform === 'win32') {
      parent.setAlwaysOnTop(true)
      parent.moveTop()
      parent.setAlwaysOnTop(false)
    }
    parent.focus()
  }

  return new Promise<GoogleDriveCallbackFile[]>((resolve) => {
    let settled = false
    let closing = false
    const closePicker = () => {
      if (picker.isDestroyed() || closing) {
        return
      }
      closing = true
      picker.hide()
      bringMainWindowForward()
      picker.close()
    }
    const finish = (files: GoogleDriveCallbackFile[]) => {
      if (settled) {
        return
      }
      settled = true
      resolve(files)
      closePicker()
    }
    pickerResults.set(picker, (targetUrl) => {
      const parsed = readGoogleDriveCallback(targetUrl)
      if (!parsed || parsed.state !== state) {
        return
      }
      finish(parsed.files)
    })
    picker.on('close', (event) => {
      if (closing || picker.isDestroyed()) {
        return
      }
      event.preventDefault()
      closePicker()
    })
    picker.on('closed', () => {
      finish([])
      setImmediate(bringMainWindowForward)
    })
    void picker.loadURL(url).catch(() => {
      // The window stays so the load error remains visible until the user closes it.
    })
  })
}
