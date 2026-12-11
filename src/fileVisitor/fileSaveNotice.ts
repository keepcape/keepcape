import { getHostContext, hasHostContext } from '@/hostContext'
import { getCurrentNotifier } from '@/notifier/notifierActivator'

const hostText = (key: string, fallback: string) =>
  hasHostContext() ? getHostContext().locale.getText(key, fallback) : fallback

/** One line: the image was saved, or it was not. */
export const notifyImageSaved = (saved: boolean) => {
  if (saved) {
    getCurrentNotifier().success(hostText('reader.fileSaved', 'Saved.'))
    return
  }
  getCurrentNotifier().error(hostText('reader.fileSaveFailed', 'Could not save.'))
}

/** One line when the browser starts a download and no path is available. */
export const notifyDownloadStarted = () => {
  getCurrentNotifier().success(hostText('reader.fileDownloadStarted', 'Download started.'))
}

export type SavedDocumentNotice = {
  /** When false, the toast keeps the path and omits the View button. */
  view?: boolean
}

/** Saved path, and a View button unless `notice.view` is false. */
export const notifySavedDocument = (openUrl: string, displayPath = openUrl, notice?: SavedDocumentNotice) => {
  if (!openUrl) {
    return
  }
  const showFile = hasHostContext() ? getHostContext().fileVisitor.showFile : undefined
  const includeView = notice?.view !== false
  if (!showFile && includeView) {
    notifyDownloadStarted()
    return
  }
  const saved = {
    detail: displayPath,
    placement: 'bottom' as const,
    duration: 8000,
  }
  if (!includeView || !showFile) {
    getCurrentNotifier().success(hostText('reader.fileSaved', 'Saved.'), saved)
    return
  }
  getCurrentNotifier().success(hostText('reader.fileSaved', 'Saved.'), {
    ...saved,
    action: {
      label: hostText('reader.annotationExportView', 'View'),
      onClick: () => {
        void showFile(openUrl).catch(() => {
          getCurrentNotifier().error(hostText('reader.fileOpenFailed', 'Could not open the file.'))
        })
      },
    },
  })
}
