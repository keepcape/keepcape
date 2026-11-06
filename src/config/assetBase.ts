/**
 * Vite `base` is an absolute CDN URL in the web production build.
 * Dev / native / test builds keep a relative or root path.
 */
export const getViteAssetBaseUrl = () => {
  const base = import.meta.env.BASE_URL
  if (typeof base === 'string' && /^https?:\/\//.test(base)) {
    return base.endsWith('/') ? base : `${base}/`
  }
  return ''
}

export const resolveAssetUrl = (path: string, assetBase = getViteAssetBaseUrl()) => {
  if (!assetBase) {
    return path
  }
  return new URL(path, assetBase).toString()
}
