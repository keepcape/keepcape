import type { FileHandle } from '@/fileVisitor'

export type OpenExternalFileRequest = {
  fileHandle: FileHandle
  extension?: string
}

type OpenExternalFileHandler = (request: OpenExternalFileRequest) => void

let pending: OpenExternalFileRequest[] = []
let handler: OpenExternalFileHandler | undefined

export const enqueueOpenExternalFile = (request: OpenExternalFileRequest) => {
  if (handler) {
    handler(request)
    return
  }
  pending.push(request)
}

export const bindOpenExternalFileHandler = (next: OpenExternalFileHandler) => {
  handler = next
  const queued = pending
  pending = []
  for (const request of queued) {
    next(request)
  }
}
