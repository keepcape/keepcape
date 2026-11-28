import type { ShareCardTheme } from './types'

export type ShareCardPalette = {
  background: string
  ink: string
  muted: string
  rule: string
  resultSurface: string
}

export type ShareCardThemeSpec = {
  id: ShareCardTheme
  labelKey: string
  labelFallback: string
  palette: ShareCardPalette
}

type Rgb = {
  r: number
  g: number
  b: number
}

type Hsl = {
  h: number
  s: number
  l: number
}

type ShareCardThemeSeed = {
  id: ShareCardTheme
  labelKey: string
  labelFallback: string
  background: string
}

const shareCardThemeSeeds: ShareCardThemeSeed[] = [
  {
    id: 'light',
    labelKey: 'reader.shareThemeLight',
    labelFallback: 'Light',
    background: '#f3eee4',
  },
  {
    id: 'sand',
    labelKey: 'reader.shareThemeSand',
    labelFallback: 'Sand',
    background: '#eedeb0',
  },
  {
    id: 'slate',
    labelKey: 'reader.shareThemeSlate',
    labelFallback: 'Slate',
    background: '#424c50',
  },
  {
    id: 'indigo',
    labelKey: 'reader.shareThemeIndigo',
    labelFallback: 'Indigo',
    background: '#3d3b4f',
  },
  {
    id: 'dark',
    labelKey: 'reader.shareThemeDark',
    labelFallback: 'Dark',
    background: '#161311',
  },
]

const parseHex = (hex: string): Rgb => ({
  r: Number.parseInt(hex.slice(1, 3), 16),
  g: Number.parseInt(hex.slice(3, 5), 16),
  b: Number.parseInt(hex.slice(5, 7), 16),
})

const relativeLuminance = ({ r, g, b }: Rgb) => {
  const toLinear = (channel: number) => {
    const value = channel / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b)
}

const rgbToHsl = ({ r, g, b }: Rgb): Hsl => {
  const red = r / 255
  const green = g / 255
  const blue = b / 255
  const max = Math.max(red, green, blue)
  const min = Math.min(red, green, blue)
  const lightness = (max + min) / 2
  if (max === min) {
    return { h: 0, s: 0, l: lightness }
  }
  const delta = max - min
  const saturation = lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min)
  let hue = 0
  if (max === red) {
    hue = (green - blue) / delta + (green < blue ? 6 : 0)
  } else if (max === green) {
    hue = (blue - red) / delta + 2
  } else {
    hue = (red - green) / delta + 4
  }
  return { h: hue / 6, s: saturation, l: lightness }
}

const hslToRgb = ({ h, s, l }: Hsl): Rgb => {
  const hue = ((h % 1) + 1) % 1
  const saturation = Math.min(1, Math.max(0, s))
  const lightness = Math.min(1, Math.max(0, l))
  if (saturation === 0) {
    const value = Math.round(lightness * 255)
    return { r: value, g: value, b: value }
  }
  const q = lightness < 0.5
    ? lightness * (1 + saturation)
    : lightness + saturation - lightness * saturation
  const p = 2 * lightness - q
  const channel = (offset: number) => {
    let value = hue + offset
    if (value < 0) {
      value += 1
    }
    if (value > 1) {
      value -= 1
    }
    if (value < 1 / 6) {
      return p + (q - p) * 6 * value
    }
    if (value < 1 / 2) {
      return q
    }
    if (value < 2 / 3) {
      return p + (q - p) * (2 / 3 - value) * 6
    }
    return p
  }
  return {
    r: Math.round(channel(1 / 3) * 255),
    g: Math.round(channel(0) * 255),
    b: Math.round(channel(-1 / 3) * 255),
  }
}

const toHex = ({ r, g, b }: Rgb) =>
  `#${[r, g, b].map((channel) => channel.toString(16).padStart(2, '0')).join('')}`

const mixWhite = (color: Rgb, amount: number): Rgb => ({
  r: Math.round(color.r * (1 - amount) + 255 * amount),
  g: Math.round(color.g * (1 - amount) + 255 * amount),
  b: Math.round(color.b * (1 - amount) + 255 * amount),
})

export const sharePaperIsLight = (background: string) =>
  relativeLuminance(parseHex(background)) > 0.4

const paletteFromBackground = (background: string): ShareCardPalette => {
  const rgb = parseHex(background)
  const { h, s } = rgbToHsl(rgb)
  const lightPaper = sharePaperIsLight(background)
  const ink = hslToRgb(lightPaper
    ? { h, s: Math.min(s * 0.85, 0.32), l: 0.13 }
    : { h, s: Math.min(s * 0.45, 0.14), l: 0.94 })
  const muted = hslToRgb(lightPaper
    ? { h, s: Math.min(s * 0.75, 0.38), l: 0.34 }
    : { h, s: Math.min(s * 0.45, 0.16), l: 0.7 })
  return {
    background,
    ink: toHex(ink),
    muted: toHex(muted),
    rule: `rgba(${ink.r}, ${ink.g}, ${ink.b}, 0.14)`,
    resultSurface: toHex(mixWhite(rgb, lightPaper ? 0.42 : 0.12)),
  }
}

export const shareCardThemes: ShareCardThemeSpec[] = shareCardThemeSeeds.map((seed) => ({
  id: seed.id,
  labelKey: seed.labelKey,
  labelFallback: seed.labelFallback,
  palette: paletteFromBackground(seed.background),
}))

const themeById = new Map(shareCardThemes.map((item) => [item.id, item]))

export const shareCardThemeIds: ShareCardTheme[] = shareCardThemes.map((item) => item.id)

export const shareCardPalette = (theme: ShareCardTheme): ShareCardPalette =>
  themeById.get(theme)?.palette ?? shareCardThemes[0].palette

export const isShareCardTheme = (value: unknown): value is ShareCardTheme =>
  typeof value === 'string' && themeById.has(value as ShareCardTheme)
