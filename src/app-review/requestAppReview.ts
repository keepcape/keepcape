import type { AppConfigFile } from '@/config/appConfig'
import { getHostContext, hasHostContext } from '@/hostContext'
import type { IHostContext } from '@/IHostContext'

export type AppReviewHost = Pick<IHostContext, 'requestReview' | 'appConfig'>

export const getAppReviewUrl = (config?: AppConfigFile) => {
  const url = config?.store?.reviewUrl?.trim()
  return url || undefined
}

const GOOGLE_PLAY_APP_ID = '15'

const isGooglePlayReviewUrl = (reviewUrl?: string) => {
  const url = reviewUrl?.trim()
  if (!url) {
    return false
  }
  try {
    const hostname = new URL(url).hostname.toLowerCase()
    return hostname === 'play.google.com' || hostname.endsWith('.play.google.com')
  } catch {
    return false
  }
}

const isGooglePlayPackage = (config?: AppConfigFile) =>
  String(config?.apiSettings?.appId ?? '') === GOOGLE_PLAY_APP_ID

export const canRequestAppReview = (context?: AppReviewHost) => {
  const host = context ?? (hasHostContext() ? getHostContext() : undefined)
  if (!host) {
    return false
  }
  const url = getAppReviewUrl(host.appConfig)
  if (!url) {
    return false
  }
  if (isGooglePlayReviewUrl(url)) {
    return isGooglePlayPackage(host.appConfig)
  }
  return true
}

export const openAppReviewUrl = (url: string) => {
  if (typeof window === 'undefined') {
    return
  }
  window.open(url, '_blank', 'noopener,noreferrer')
}

export const requestAppReview = async (context?: AppReviewHost) => {
  const host = context ?? (hasHostContext() ? getHostContext() : undefined)
  if (!host) {
    return
  }
  if (host.requestReview) {
    try {
      await host.requestReview()
      return
    } catch {
      // Native review is quota-gated and may fail on sideloads; fall back to the store page.
    }
  }
  const url = getAppReviewUrl(host.appConfig)
  if (url) {
    openAppReviewUrl(url)
  }
}
