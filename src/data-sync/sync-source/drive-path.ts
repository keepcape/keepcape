/** Folder names under the drive root. Empty input selects the default sync folder. */
export const resolveRoot = (root: string | undefined) => {
  const segments = (root?.trim() || 'keepcape').split('/').filter(Boolean)
  if (segments.length === 0 || segments.some((segment) => segment === '.' || segment === '..')) {
    throw new Error('Drive root must be a folder path')
  }
  return segments
}

/** Relative path under the drive root. Segments keep the caller's case. */
export const resolveFilePath = (path: string) => {
  const segments = path.split('/')
  if (
    segments.length === 0 ||
    segments.some((segment) => segment.length === 0 || segment === '.' || segment === '..' || segment.includes('\\'))
  ) {
    throw new Error('File path must stay inside the drive folder')
  }
  return segments.join('/')
}
