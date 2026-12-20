import { useNotifier } from '@/notifier/useNotifier'

export type FileSaveNoticePorts = {
  locale?: { getText: (key: string, fallback: string) => string }
  showFile?: (url: string) => Promise<void>
}

const hostText = (ports: FileSaveNoticePorts | undefined, key: string, fallback: string) =>
  ports?.locale?.getText(key, fallback) ?? fallback

/** One line: the image was saved, or it was not. */
export const notifyImageSaved = (saved: boolean, ports?: FileSaveNoticePorts) => {
  if (saved) {
    useNotifier().success(hostText(ports, 'reader.fileSaved', 'Saved.'))
    return
  }
  useNotifier().error(hostText(ports, 'reader.fileSaveFailed', 'Could not save.'))
}

/** One line when the browser starts a download and no path is available. */
export const notifyDownloadStarted = (ports?: FileSaveNoticePorts) => {
  useNotifier().success(hostText(ports, 'reader.fileDownloadStarted', 'Download started.'))
}

export type SavedDocumentNotice = {
  /** When false, the toast keeps the path and omits the View button. */
  view?: boolean
}

/** Saved path, and a View button unless `notice.view` is false. */
export const notifySavedDocument = (
  openUrl: string,
  displayPath = openUrl,
  notice?: SavedDocumentNotice,
  ports?: FileSaveNoticePorts,
) => {
  if (!openUrl) {
    return
  }
  const showFile = ports?.showFile
  const includeView = notice?.view !== false
  if (!showFile && includeView) {
    notifyDownloadStarted(ports)
    return
  }
  const saved = {
    detail: displayPath,
    placement: 'bottom' as const,
    duration: 8000,
  }
  if (!includeView || !showFile) {
    useNotifier().success(hostText(ports, 'reader.fileSaved', 'Saved.'), saved)
    return
  }
  useNotifier().success(hostText(ports, 'reader.fileSaved', 'Saved.'), {
    ...saved,
    action: {
      label: hostText(ports, 'reader.annotationExportView', 'View'),
      onClick: () => {
        void showFile(openUrl).catch(() => {
          useNotifier().error(hostText(ports, 'reader.fileOpenFailed', 'Could not open the file.'))
        })
      },
    },
  })
}
