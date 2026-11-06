const containerPrefixPattern = /^(file:\/\/.*?\/Containers\/Data\/Application\/[^/]+)/i

/** Prefix through `Containers/Data/Application/<uuid>`, or empty when the path is not an app container. */
export const iosApplicationContainerPrefix = (path: string) => {
  const match = containerPrefixPattern.exec(path.trim())
  return match?.[1] ?? ''
}

/**
 * Xcode reinstalls the app on each Run and moves Documents into a new container UUID.
 * Stored absolute file URLs keep the old UUID. Swap that segment and keep the rest.
 */
export const rebaseIosContainerPath = (storedPath: string, currentContainerPrefix: string) => {
  if (!storedPath || !currentContainerPrefix) {
    return storedPath
  }
  const current = iosApplicationContainerPrefix(currentContainerPrefix)
  if (!current) {
    return storedPath
  }
  const match = /^(file:\/\/.*?\/Containers\/Data\/Application\/[^/]+)(\/.*)?$/i.exec(storedPath)
  if (!match) {
    return storedPath
  }
  if (match[1] === current) {
    return storedPath
  }
  return `${current}${match[2] ?? ''}`
}
