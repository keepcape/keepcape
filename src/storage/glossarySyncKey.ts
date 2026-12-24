export const glossaryStorageKey = (simpleId: string, to: string) => `${simpleId}:${to}`

export const parseGlossarySyncKey = (key: string) => {
  const index = key.indexOf(':')
  if (index <= 0 || index >= key.length - 1) {
    return undefined
  }
  return { simpleId: key.slice(0, index), to: key.slice(index + 1) }
}
