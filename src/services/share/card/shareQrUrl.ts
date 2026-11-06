const SHARE_ORIGIN = 'https://keepcape.com'

export const readSharePromotionCode = (msid?: string | null) => msid?.trim() || ''

export const buildShareQrUrl = (msid?: string | null) => {
  const code = readSharePromotionCode(msid)
  if (!code) {
    return SHARE_ORIGIN
  }
  return `${SHARE_ORIGIN}/?msid=${encodeURIComponent(code)}`
}
