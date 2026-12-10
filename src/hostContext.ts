import type { IHostContext } from './IHostContext'

let currentContext: IHostContext | undefined

export const getHostContext = () => {
  if (!currentContext) {
    throw new Error('AppHost has not been started. Call start() first.')
  }
  return currentContext
}

export const hasHostContext = () => currentContext != null

export const setHostContext = (context: IHostContext) => {
  currentContext = context
}

export const joinHostAssetUrl = (path: string) => {
  if (!hasHostContext()) {
    return path.replace(/^\//, '')
  }
  const baseUrl = getHostContext().baseUrl
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`
  return `${normalizedBase}${path.replace(/^\//, '')}`
}
