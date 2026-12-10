import { getHostContext, hasHostContext } from '@/hostContext'
import { toErrorMessage } from '@/lib/toErrorMessage'
import { beginNetdiskOauth, releaseUnusedOauthPopup } from '@/netdisk/oauthPopup'
import { useBookshelfStore } from '../useBookshelfStore'
import { importGoogleDriveFiles } from './importGoogleDriveFiles'
import { pickGoogleDriveBooks, type GoogleDrivePickResult } from './googleDrive'

type Translate = (key: string, fallback: string) => string

let isPickingGoogle = false

const googleDriveFailureMessage = (
  translate: Translate,
  reason: Extract<GoogleDrivePickResult, { ok: false }>['reason'],
) => {
  if (reason === 'need-login') {
    return ''
  }
  if (reason === 'auth-failed') {
    return translate(
      'bookshelf.importGoogleAuthFailed',
      'Could not authorize Google Drive. Try again.',
    )
  }
  if (reason === 'missing-config') {
    return translate('bookshelf.importGoogleMissingConfig', 'Google Drive is not configured.')
  }
  return translate('bookshelf.importGooglePickerFailed', 'Could not open Google Drive.')
}

export const pickGoogleDriveIntoShelf = async (input: {
  folderId?: string
  translate: Translate
  notifyError: (message: string, options?: { duration?: number }) => void
  notifyInfo: (message: string, options?: { duration?: number }) => void
}) => {
  const bookshelf = useBookshelfStore()
  if (bookshelf.isImporting || isPickingGoogle) {
    return
  }
  beginNetdiskOauth({
    usesEmbeddedOauth: hasHostContext() && !!getHostContext().usesEmbeddedOauth,
  })
  isPickingGoogle = true
  try {
    const picked = await pickGoogleDriveBooks()
    if (picked.ok === false) {
      const message = googleDriveFailureMessage(input.translate, picked.reason)
      if (message) {
        input.notifyError(message)
      }
      return
    }
    if (picked.unsupported > 0) {
      input.notifyError(
        input.translate(
          'bookshelf.importGoogleUnsupported',
          'Some selected files use a format this reader cannot open.',
        ),
      )
    }
    if (picked.files.length === 0) {
      return
    }
    const imported = await importGoogleDriveFiles(picked.files, input.folderId)
    if (imported.failed === 0) {
      return
    }
    const message =
      imported.failure === 'auth'
        ? input.translate(
            'bookshelf.importGoogleAuthFailed',
            'Could not authorize Google Drive. Try again.',
          )
        : input.translate(
            'bookshelf.importGoogleDownloadFailed',
            'Could not download from Google Drive.',
          )
    if (imported.failure === 'auth') {
      bookshelf.errorMessage = message
      input.notifyError(message)
      return
    }
    input.notifyError(message, { duration: 5000 })
  } catch (error) {
    input.notifyError(toErrorMessage(error))
  } finally {
    releaseUnusedOauthPopup()
    isPickingGoogle = false
  }
}
