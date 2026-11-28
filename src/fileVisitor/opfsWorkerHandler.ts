type WorkerScope = {
  postMessage: (message: unknown, transfer?: Transferable[]) => void
}

const workerSelf = self as unknown as WorkerScope

let rootDirectory: FileSystemDirectoryHandle | null = null

/** Drop the cached OPFS root. Tests use this so the next call reads storage again. */
export const resetOpfsWorkerRoot = () => {
  rootDirectory = null
}

const initRootDirectory = async (): Promise<FileSystemDirectoryHandle> => {
  if (!rootDirectory) {
    rootDirectory = await navigator.storage.getDirectory()
  }
  return rootDirectory
}

/**
 * Normalize an OPFS relative path: trim and strip leading/trailing `/`.
 */
const normalizeOpfsPath = (path: string): string => {
  if (typeof path !== 'string') {
    return ''
  }
  return path.trim().replace(/^\/+|\/+$/g, '')
}

const ensureDirectory = async (path: string): Promise<FileSystemDirectoryHandle> => {
  const root = await initRootDirectory()
  const normalized = normalizeOpfsPath(path)
  if (!normalized) {
    return root
  }
  const parts = normalized.split('/').filter((part) => part)
  let currentDir = root

  for (const part of parts) {
    try {
      currentDir = await currentDir.getDirectoryHandle(part)
    } catch {
      currentDir = await currentDir.getDirectoryHandle(part, { create: true })
    }
  }
  return currentDir
}

const getParentDirectory = async (filePath: string): Promise<FileSystemDirectoryHandle> => {
  const parts = filePath.split('/').filter((part) => part)
  if (parts.length <= 1) {
    return await initRootDirectory()
  }
  const dirPath = parts.slice(0, -1).join('/')
  return await ensureDirectory(dirPath)
}

const saveFile = async (filePath: string, data: ArrayBuffer, mimetype: string): Promise<string> => {
  if (!filePath || typeof filePath !== 'string') {
    throw new Error('Invalid file path: filePath must be a non-empty string')
  }
  if (!data || !(data instanceof ArrayBuffer)) {
    throw new Error('Invalid data: data must be an ArrayBuffer')
  }

  const normalizedPath = normalizeOpfsPath(filePath)
  if (!normalizedPath) {
    throw new Error('Invalid file path: path cannot be empty')
  }

  const parentDir = await getParentDirectory(normalizedPath)
  const fileName = normalizedPath.split('/').pop() || ''
  if (!fileName) {
    throw new Error('Invalid file path: file name cannot be empty')
  }

  let fileHandle: FileSystemFileHandle
  try {
    fileHandle = await parentDir.getFileHandle(fileName)
  } catch {
    fileHandle = await parentDir.getFileHandle(fileName, { create: true })
  }
  // console.log('filePath', filePath, 'data', data)
  const writable = await fileHandle.createWritable()
  try {
    await writable.write(data)
    await writable.close()
    return normalizedPath
  } catch (error) {
    await discardWritable(writable)
    try {
      await parentDir.removeEntry(fileName)
    } catch {
      // The failed write must not stay as a complete cache file.
    }
    throw error
  }
}

const writeAt = async (filePath: string, position: number, data: ArrayBuffer) => {
  if (!filePath || typeof filePath !== 'string') {
    throw new Error('Invalid file path: filePath must be a non-empty string')
  }
  if (!data || !(data instanceof ArrayBuffer)) {
    throw new Error('Invalid data: data must be an ArrayBuffer')
  }
  const normalizedPath = normalizeOpfsPath(filePath)
  if (!normalizedPath) {
    throw new Error('Invalid file path: path cannot be empty')
  }
  const parentDir = await getParentDirectory(normalizedPath)
  const fileName = normalizedPath.split('/').pop() || ''
  if (!fileName) {
    throw new Error('Invalid file path: file name cannot be empty')
  }
  let fileHandle: FileSystemFileHandle
  try {
    fileHandle = await parentDir.getFileHandle(fileName)
  } catch {
    fileHandle = await parentDir.getFileHandle(fileName, { create: true })
  }
  const writable = await fileHandle.createWritable({ keepExistingData: true })
  try {
    await writable.write({ type: 'write', position, data })
    await writable.close()
  } catch (error) {
    await discardWritable(writable)
    throw error
  }
}

const discardWritable = async (writable: FileSystemWritableFileStream) => {
  const stream = writable as FileSystemWritableFileStream & { abort?: () => Promise<void> }
  if (typeof stream.abort === 'function') {
    try {
      await stream.abort()
      return
    } catch {
      // Fall through to close when abort is unavailable.
    }
  }
  try {
    await writable.close()
  } catch {
    // Prefer the original write error.
  }
}

const getFileHandle = async (filePath: string): Promise<FileSystemFileHandle> => {
  const root = await initRootDirectory()
  const parts = normalizeOpfsPath(filePath).split('/').filter((part) => part)
  if (parts.length === 0) {
    throw new Error('Invalid file path')
  }
  let currentDir = root
  for (let i = 0; i < parts.length - 1; i++) {
    currentDir = await currentDir.getDirectoryHandle(parts[i])
  }
  return currentDir.getFileHandle(parts[parts.length - 1])
}

const moveFile = async (fromPath: string, toPath: string): Promise<string> => {
  const normalizedTo = normalizeOpfsPath(toPath)
  if (!normalizedTo) {
    throw new Error('Invalid file path: path cannot be empty')
  }
  const source = await getFileHandle(fromPath)
  const parent = await getParentDirectory(normalizedTo)
  const fileName = normalizedTo.split('/').pop() || ''
  if (!fileName) {
    throw new Error('Invalid file path: file name cannot be empty')
  }
  try {
    await parent.removeEntry(fileName)
  } catch {
    // Destination may not exist yet.
  }
  const movable = source as FileSystemFileHandle & {
    move?: (directory: FileSystemDirectoryHandle, name: string) => Promise<void>
  }
  if (typeof movable.move === 'function') {
    await movable.move(parent, fileName)
    return normalizedTo
  }
  const file = await source.getFile()
  await saveFile(toPath, await file.arrayBuffer(), file.type)
  await deleteFile(fromPath)
  return normalizedTo
}

const readFile = async (filePath: string): Promise<File> => {
  const fileHandle = await getFileHandle(filePath)
  return await fileHandle.getFile()
}

/**
 * Copy one range out of an OPFS file. The caller transfers only this buffer.
 */
export const sliceStoredFile = async (file: Blob, offset: number, length: number): Promise<ArrayBuffer> => {
  if (!Number.isInteger(offset) || offset < 0 || !Number.isInteger(length) || length < 0) {
    throw new Error('offset and length are required for readFileChunk action')
  }
  return await file.slice(offset, offset + length).arrayBuffer()
}

const readFileChunk = async (filePath: string, offset: number, length: number): Promise<ArrayBuffer> => {
  const file = await readFile(filePath)
  return await sliceStoredFile(file, offset, length)
}

/** Full bytes for a caller that cannot read the lazy OPFS file. */
const readFileBytes = async (filePath: string) => {
  const file = await readFile(filePath)
  return {
    data: await file.arrayBuffer(),
    fileName: file.name,
    mimetype: file.type,
    lastModified: file.lastModified,
  }
}

/**
 * Delete a file. Unlike {@link deleteDirectory}, this targets a file path
 * (including files at the OPFS root such as `abc.epub`).
 */
const deleteFile = async (filePath: string): Promise<void> => {
  const normalizedPath = normalizeOpfsPath(filePath)
  if (!normalizedPath) {
    throw new Error('Invalid file path')
  }

  const root = await initRootDirectory()
  const parts = normalizedPath.split('/').filter((part) => part)
  if (parts.length === 0) {
    throw new Error('Invalid file path')
  }

  let currentDir = root
  for (let i = 0; i < parts.length - 1; i++) {
    currentDir = await currentDir.getDirectoryHandle(parts[i])
  }

  await currentDir.removeEntry(parts[parts.length - 1])
}

const fileExists = async (filePath: string): Promise<boolean> => {
  try {
    await getFileHandle(filePath)
    return true
  } catch {
    return false
  }
}

const getFileSize = async (filePath: string): Promise<number> => {
  const file = await (await getFileHandle(filePath)).getFile()
  return file.size
}

const listFiles = async (dirPath = ''): Promise<string[]> => {
  const root = await initRootDirectory()
  const normalizedDir = normalizeOpfsPath(dirPath)
  let targetDir = root

  if (normalizedDir) {
    const parts = normalizedDir.split('/').filter((part) => part)
    for (const part of parts) {
      targetDir = await targetDir.getDirectoryHandle(part)
    }
  }

  const files: string[] = []
  const prefix = normalizedDir ? `${normalizedDir}/` : ''
  for await (const [name, handle] of targetDir.entries()) {
    if (handle.kind === 'file') {
      files.push(`${prefix}${name}`)
    }
  }
  return files
}

const deleteDirectory = async (dirPath: string): Promise<void> => {
  const normalizedPath = normalizeOpfsPath(dirPath)
  const root = await initRootDirectory()

  if (!normalizedPath) {
    for await (const [name, handle] of root.entries()) {
      if (handle.kind === 'file') {
        await deleteFile(name)
      } else if (handle.kind === 'directory') {
        await deleteDirectory(name)
      }
    }
    return
  }

  const parts = normalizedPath.split('/').filter((part) => part)
  if (parts.length === 0) {
    throw new Error('Invalid directory path: cannot delete OPFS root')
  }

  let currentDir = root
  for (let i = 0; i < parts.length - 1; i++) {
    currentDir = await currentDir.getDirectoryHandle(parts[i])
  }
  await currentDir.removeEntry(parts[parts.length - 1], { recursive: true })
}

const getDirectorySize = async (dirPath = ''): Promise<number> => {
  const root = await initRootDirectory()
  const normalizedDir = normalizeOpfsPath(dirPath)
  let targetDir = root

  if (normalizedDir) {
    const parts = normalizedDir.split('/').filter((part) => part)
    for (const part of parts) {
      targetDir = await targetDir.getDirectoryHandle(part)
    }
  }

  let totalSize = 0
  const calculateSize = async (dir: FileSystemDirectoryHandle): Promise<void> => {
    for await (const [, handle] of dir.entries()) {
      if (handle.kind === 'file') {
        const file = await (handle as FileSystemFileHandle).getFile()
        totalSize += file.size
      } else if (handle.kind === 'directory') {
        await calculateSize(handle as FileSystemDirectoryHandle)
      }
    }
  }

  await calculateSize(targetDir)
  return totalSize
}

const postSuccess = (payload: Record<string, unknown>, transfer?: Transferable[]) => {
  workerSelf.postMessage({ ...payload, state: 'SUCCESS' }, transfer)
}

/**
 * Handle one OPFS worker message from the main thread.
 */
export const handleOpfsWorkerMessage = async (data: Record<string, unknown>) => {
  const eventId = data.eventId
  const action = data.action
  try {
    switch (action) {
      case 'writeAt': {
        const filePath = data.filePath as string
        const fileData = data.fileData as ArrayBuffer
        const position = Number(data.position)
        if (!filePath || !Number.isInteger(position) || position < 0) {
          throw new Error('filePath and position are required for writeAt action')
        }
        await writeAt(filePath, position, fileData)
        return postSuccess({ eventId, action, message: 'File range written' })
      }
      case 'saveFile': {
        const filePath = data.filePath as string
        const fileData = data.fileData as ArrayBuffer
        if (!filePath) {
          throw new Error('filePath is required for saveFile action')
        }
        const path = await saveFile(filePath, fileData, String(data.mimetype ?? ''))
        return postSuccess(
          {
            eventId,
            action,
            filePath: path,
            data: fileData,
            message: 'File saved successfully',
          },
          [fileData],
        )
      }
      case 'readFile': {
        const file = await readFile(data.filePath as string)
        // The File stays backed by OPFS. Cloning the message does not copy its bytes.
        return postSuccess({
          eventId,
          action,
          file,
          message: 'File read successfully',
        })
      }
      case 'readFileChunk': {
        const offset = Number(data.offset)
        const length = Number(data.length)
        const filePath = data.filePath as string
        if (!filePath) {
          throw new Error('filePath is required for readFileChunk action')
        }
        const bytes = await readFileChunk(filePath, offset, length)
        return postSuccess({ eventId, action, data: bytes }, [bytes])
      }
      case 'readFileBytes': {
        const filePath = data.filePath as string
        if (!filePath) {
          throw new Error('filePath is required for readFileBytes action')
        }
        const stored = await readFileBytes(filePath)
        return postSuccess(
          {
            eventId,
            action,
            data: stored.data,
            fileName: stored.fileName,
            mimetype: stored.mimetype,
            lastModified: stored.lastModified,
          },
          [stored.data],
        )
      }
      case 'deleteFile': {
        await deleteFile(data.filePath as string)
        return postSuccess({ eventId, action, message: 'File deleted successfully' })
      }
      case 'moveFile': {
        const fromPath = data.fromPath as string
        const toPath = data.toPath as string
        if (!fromPath || !toPath) {
          throw new Error('fromPath and toPath are required for moveFile action')
        }
        const filePath = await moveFile(fromPath, toPath)
        return postSuccess({ eventId, action, filePath, message: 'File moved successfully' })
      }
      case 'fileExists': {
        const exists = await fileExists(data.filePath as string)
        return postSuccess({ eventId, action, exists })
      }
      case 'getFileSize': {
        const size = await getFileSize(data.filePath as string)
        return postSuccess({ eventId, action, size })
      }
      case 'listFiles': {
        const files = await listFiles((data.dirPath as string) || '')
        return postSuccess({ eventId, action, files })
      }
      case 'deleteDirectory': {
        await deleteDirectory(data.dirPath as string)
        return postSuccess({ eventId, action, message: 'Directory deleted successfully' })
      }
      case 'getDirectorySize': {
        const size = await getDirectorySize((data.dirPath as string) || '')
        return postSuccess({ eventId, action, size })
      }
      default: {
        return workerSelf.postMessage({
          eventId,
          action,
          state: 'FAIL',
          message: `Unknown action: ${action}`,
        })
      }
    }
  } catch (error) {
    return workerSelf.postMessage({
      eventId,
      action,
      state: 'ERROR',
      error: error instanceof Error ? error.message : String(error),
    })
  }
}
