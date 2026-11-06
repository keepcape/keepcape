/**
 * Strip characters that are illegal in file names and collapse whitespace to `_`.
 */
export const sanitizeFileName = (fileName: string) =>
  fileName.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/\s+/g, '_')
