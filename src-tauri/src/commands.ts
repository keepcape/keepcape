import { invoke } from '@tauri-apps/api/core'

const encodePathHeader = (path: string) => encodeURIComponent(path)

export const readFileBytes = async (path: string) => invoke<ArrayBuffer>('read_file', { path })

export const readFileChunkBytes = async (path: string, offset: number, len: number) => {
  const data = await invoke<ArrayBuffer>('read_file_chunk', { path, offset, len })
  return new Uint8Array(data)
}

export const writeFileBytes = async (path: string, data: Uint8Array, position?: number) => {
  const headers: Record<string, string> = {
    path: encodePathHeader(path),
  }
  if (position != null) {
    headers.position = String(position)
  }
  await invoke('write_file', data, { headers })
}

export const fileLength = (path: string) => invoke<number>('file_len', { path })

export const fileExists = (path: string) => invoke<boolean>('exists_file', { path })

export const isDirectory = (path: string) => invoke<boolean>('is_directory', { path })

export const renamePath = (from: string, to: string) => invoke<boolean>('rename_path', { from, to })

export const removeFile = (path: string) => invoke('remove_file', { path })

export const makeDirectory = (path: string) => invoke('mkdir', { path })

export const removeDirectory = (path: string) => invoke('remove_dir', { path })

export const listFiles = (directory: string, extensions: string) =>
  invoke<string[]>('list_files', { directory, extensions })

export const listDirectories = (directory: string) => invoke<string[]>('list_directories', { directory })

export const countFiles = (directory: string, includeSubfolders: boolean, extensions: string) =>
  invoke<number>('file_count', { directory, includeSubfolders, extensions })

export const containsFiles = (directory: string, extensions: string) =>
  invoke<boolean>('check_contain_files', { directory, extensions })

export const directorySize = (path: string) => invoke<number>('dir_size', { path })

export const userPictureDirectory = () => invoke<string>('user_picture_directory')
