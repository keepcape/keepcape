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

export const isCnOemReview = (config?: AppConfigFile) => config?.store?.reviewKind === 'cn-oem'

export const isAppGalleryReview = (config?: AppConfigFile) =>
  config?.store?.reviewKind === 'app-gallery'

export const canRequestAppReview = (context?: AppReviewHost) => {
  const host = context ?? (hasHostContext() ? getHostContext() : undefined)
  if (!host) {
    return false
  }
  if (isCnOemReview(host.appConfig) || isAppGalleryReview(host.appConfig)) {
    return true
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

const isIosDevice = () => {
  if (typeof navigator === 'undefined') {
    return false
  }
  const ua = navigator.userAgent || ''
  if (/iPad|iPhone|iPod/i.test(ua)) {
    return true
  }
  return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1
}

const isAppleStoreHost = (hostname: string) => {
  const host = hostname.toLowerCase()
  return host === 'apps.apple.com' || host === 'itunes.apple.com' || host.endsWith('.apps.apple.com')
}

/** Apple product pages become the write-review composer. iOS opens the App Store app. */
export const toWriteReviewUrl = (reviewUrl: string) => {
  let url: URL
  try {
    url = new URL(reviewUrl)
  } catch {
    return reviewUrl
  }
  if (!isAppleStoreHost(url.hostname)) {
    return reviewUrl
  }
  url.searchParams.set('action', 'write-review')
  if (isIosDevice()) {
    return `itms-apps://${url.host}${url.pathname}${url.search}${url.hash}`
  }
  return url.toString()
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
  if (isCnOemReview(host.appConfig) || isAppGalleryReview(host.appConfig)) {
    try {
      await host.requestReview?.()
    } catch {
      // The native review page could not open. The dialog is already closed.
    }
    return
  }
  const url = getAppReviewUrl(host.appConfig)
  if (url) {
    openAppReviewUrl(toWriteReviewUrl(url))
  }
}
