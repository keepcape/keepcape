const PROVISIONAL_SOURCES = ['baidu', 'googledrive', 'onedrive', 'dropbox', 'opds'] as const

export type ProvisionalSource = (typeof PROVISIONAL_SOURCES)[number]

/** Shelf identity used before the file bytes have been sampled. */
export const provisionalSimpleId = (from: ProvisionalSource, customFileId: string) =>
  `${from}:${customFileId.trim()}`

/** True when `simpleId` is `source:remoteId` rather than a content MD5. */
export const isProvisionalSimpleId = (simpleId?: string) => {
  const value = simpleId?.trim() ?? ''
  return PROVISIONAL_SOURCES.some(
    (source) => value.startsWith(`${source}:`) && value.length > source.length + 1,
  )
}

/** Identity for a remote import that already has a provider id. Absent when the id is empty. */
export const provisionalRemoteMaterial = (
  from: ProvisionalSource,
  customFileId: string,
  size: number,
) => {
  const id = customFileId.trim()
  if (!id) {
    return undefined
  }
  return {
    simpleId: provisionalSimpleId(from, id),
    customFileId: id,
    size: size > 0 ? size : 0,
  }
}
