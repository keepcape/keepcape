import { getHostContext, hasHostContext } from '@/hostContext'
import { getAppNotifier } from '@/notifier/getAppNotifier'

const hostText = (key: string, fallback: string) =>
  hasHostContext() ? getHostContext().locale.getText(key, fallback) : fallback

/** One line: the image was saved, or it was not. */
export const notifyImageSaved = (saved: boolean) => {
  if (saved) {
    getAppNotifier().success(hostText('reader.fileSaved', 'Saved.'))
    return
  }
  getAppNotifier().error(hostText('reader.fileSaveFailed', 'Could not save.'))
}

/** One line when the browser starts a download and no path is available. */
export const notifyDownloadStarted = () => {
  getAppNotifier().success(hostText('reader.fileDownloadStarted', 'Download started.'))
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
    getAppNotifier().success(hostText('reader.fileSaved', 'Saved.'), saved)
    return
  }
  getAppNotifier().success(hostText('reader.fileSaved', 'Saved.'), {
    ...saved,
    action: {
      label: hostText('reader.annotationExportView', 'View'),
      onClick: () => {
        void showFile(openUrl).catch(() => {
          getAppNotifier().error(hostText('reader.fileOpenFailed', 'Could not open the file.'))
        })
      },
    },
  })
}
