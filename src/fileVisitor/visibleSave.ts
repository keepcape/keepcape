const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.gif', '.bmp', '.webp']

export const fileExtension = (fileName: string) => {
  const dot = fileName.lastIndexOf('.')
  if (dot <= 0) {
    return ''
  }
  return fileName.slice(dot).toLowerCase()
}

export const isImageFileName = (fileName: string) => IMAGE_EXTENSIONS.includes(fileExtension(fileName))

export const numberedFileName = (fileName: string, index: number) => {
  const dot = fileName.lastIndexOf('.')
  if (dot <= 0) {
    return `${fileName} (${index})`
  }
  return `${fileName.slice(0, dot)} (${index})${fileName.slice(dot)}`
}

export const joinPath = (directory: string, name: string, separator: string) => {
  const root = directory.endsWith('/') || directory.endsWith('\\') ? directory.slice(0, -1) : directory
  return `${root}${separator}${name}`
}

export const uniqueSavePath = async (
  directory: string,
  fileName: string,
  separator: string,
  exists: (path: string) => Promise<boolean>,
) => {
  const first = joinPath(directory, fileName, separator)
  if (!(await exists(first))) {
    return first
  }
  for (let index = 2; index < 1000; index += 1) {
    const candidate = joinPath(directory, numberedFileName(fileName, index), separator)
    if (!(await exists(candidate))) {
      return candidate
    }
  }
  throw new Error('Could not save')
}
