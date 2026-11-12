import { ReaderHub } from '@foxycape/core/ReaderHub'

const collectFullscreenDocuments = () => {
  const documents: Document[] = []
  const add = (ownerDocument?: Document | null) => {
    if (!ownerDocument?.fullscreenElement || documents.includes(ownerDocument)) {
      return
    }
    documents.push(ownerDocument)
  }
  if (typeof document !== 'undefined') {
    add(document)
  }
  for (const reader of ReaderHub.readers) {
    const loaded = reader.getRenderer()?.getLoadedDocuments() ?? []
    for (const doc of loaded) {
      add(doc.getContentContainer()?.ownerDocument)
    }
  }
  return documents
}

/**
 * Exit top-level fullscreen and any fullscreen element inside a loaded content iframe.
 * @returns Whether a fullscreen session was active.
 */
export const exitContentFullscreen = () => {
  const documents = collectFullscreenDocuments()
  if (documents.length === 0) {
    return false
  }
  for (const ownerDocument of documents) {
    void ownerDocument.exitFullscreen().catch(() => undefined)
  }
  return true
}
