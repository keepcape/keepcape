import { Theme } from '@foxycape/core/kernal'
import { DARK_THEME_NAME, getThemeDefinition } from './theme-catalog'

export const TEXT_BRIGHTNESS_MIN = 0.3
export const TEXT_BRIGHTNESS_MAX = 1
export const TEXT_BRIGHTNESS_STEP = 0.01

const FALLBACK_DARK_TEXT_COLOR = 'rgba(255, 255, 255, 0.76)'

const clamp01 = (value: number) => Math.min(1, Math.max(0, value))

export const clampContentTextColorAlpha = (value: number) => {
  const clamped = Math.min(TEXT_BRIGHTNESS_MAX, Math.max(TEXT_BRIGHTNESS_MIN, value))
  return Number(clamped.toFixed(2))
}

export const parseCssColorChannels = (color: string) => {
  const raw = color.trim()
  const rgba = raw.match(
    /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i,
  )
  if (rgba) {
    return {
      r: Number(rgba[1]),
      g: Number(rgba[2]),
      b: Number(rgba[3]),
      alpha: rgba[4] != null ? Number(rgba[4]) : 1,
    }
  }
  const hex = raw.match(/^#([0-9a-f]{3,8})$/i)
  if (!hex) {
    return undefined
  }
  let digits = hex[1]
  if (digits.length === 3 || digits.length === 4) {
    digits = [...digits].map((item) => `${item}${item}`).join('')
  }
  if (digits.length !== 6 && digits.length !== 8) {
    return undefined
  }
  return {
    r: parseInt(digits.slice(0, 2), 16),
    g: parseInt(digits.slice(2, 4), 16),
    b: parseInt(digits.slice(4, 6), 16),
    alpha: digits.length === 8 ? parseInt(digits.slice(6, 8), 16) / 255 : 1,
  }
}

export const parseCssColorAlpha = (color: string, fallback = 1) => {
  const channels = parseCssColorChannels(color)
  if (!channels || !Number.isFinite(channels.alpha)) {
    return fallback
  }
  return clamp01(channels.alpha)
}

export const withCssColorAlpha = (color: string, alpha: number) => {
  const nextAlpha = clampContentTextColorAlpha(alpha)
  const channels = parseCssColorChannels(color) ?? parseCssColorChannels(FALLBACK_DARK_TEXT_COLOR)
  if (!channels) {
    return `rgba(255, 255, 255, ${nextAlpha})`
  }
  return `rgba(${channels.r}, ${channels.g}, ${channels.b}, ${nextAlpha})`
}

export const cloneTheme = (source: Theme) => {
  const theme = Object.assign(new Theme(), source)
  if (source.vars) {
    theme.vars = { ...source.vars }
  }
  return theme
}

export const getDefaultContentTextColorAlpha = () => {
  const definition = getThemeDefinition(DARK_THEME_NAME)
  return clampContentTextColorAlpha(
    parseCssColorAlpha(definition?.contentTextColor ?? FALLBACK_DARK_TEXT_COLOR, 0.76),
  )
}

export const pickContentTextColorAlpha = (value: unknown) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return undefined
  }
  const next = clampContentTextColorAlpha(value)
  if (Math.abs(next - getDefaultContentTextColorAlpha()) <= TEXT_BRIGHTNESS_STEP / 2) {
    return undefined
  }
  return next
}

export const resolveContentTextColorAlpha = (value: unknown) => {
  return pickContentTextColorAlpha(value) ?? getDefaultContentTextColorAlpha()
}
