import { getHostContext, hasHostContext } from '@/hostContext'
import type { ShareCardPrefs, ShareFontChoice } from './types'

const TABLE = 'share-card'
const KEY = 'editor'
const INTRO_KEY = 'intro-seen'
export const SHARE_FONT_LIMIT = 8

export const fallbackShareFont = (): ShareFontChoice => ({
  name: 'serif',
  title: 'Serif',
  family: 'Georgia, "Iowan Old Style", "Palatino Linotype", Palatino, "Songti SC", "Noto Serif SC", serif',
})

const defaultPrefs = (): ShareCardPrefs => ({
  theme: 'light',
  showQr: true,
  fontName: '',
  recentFonts: [],
})

const isFont = (value: unknown): value is ShareFontChoice => {
  if (!value || typeof value !== 'object') {
    return false
  }
  const font = value as ShareFontChoice
  return Boolean(font.name?.trim() && font.family?.trim())
}

const normalize = (value: unknown): ShareCardPrefs => {
  const base = defaultPrefs()
  if (!value || typeof value !== 'object') {
    return base
  }
  const stored = value as Partial<ShareCardPrefs>
  const recentFonts = Array.isArray(stored.recentFonts)
    ? stored.recentFonts.filter(isFont).slice(0, SHARE_FONT_LIMIT)
    : []
  return {
    theme: stored.theme === 'dark' ? 'dark' : 'light',
    showQr: stored.showQr !== false,
    fontName: typeof stored.fontName === 'string' ? stored.fontName : '',
    recentFonts,
  }
}

export const rememberShareFont = (
  fonts: ShareFontChoice[],
  next: ShareFontChoice,
  limit = SHARE_FONT_LIMIT,
): ShareFontChoice[] => {
  const rest = fonts.filter((font) => font.name !== next.name)
  return [next, ...rest].slice(0, limit)
}

export const loadShareCardPrefs = async (): Promise<ShareCardPrefs> => {
  if (!hasHostContext()) {
    return defaultPrefs()
  }
  try {
    const stored = await getHostContext().storage.kv.get<unknown>(TABLE, KEY)
    return normalize(stored)
  } catch {
    return defaultPrefs()
  }
}

export const loadShareIntroSeen = async (): Promise<boolean> => {
  if (!hasHostContext()) {
    return false
  }
  try {
    return (await getHostContext().storage.kv.get<boolean>(TABLE, INTRO_KEY)) === true
  } catch {
    return false
  }
}

export const markShareIntroSeen = async (): Promise<void> => {
  if (!hasHostContext()) {
    return
  }
  try {
    await getHostContext().storage.kv.set(TABLE, INTRO_KEY, true)
  } catch {
    // The tip can show again if this write does not stick.
  }
}

export const saveShareCardPrefs = async (prefs: ShareCardPrefs): Promise<void> => {
  if (!hasHostContext()) {
    return
  }
  await getHostContext().storage.kv.set(TABLE, KEY, {
    theme: prefs.theme,
    showQr: prefs.showQr,
    fontName: prefs.fontName,
    recentFonts: prefs.recentFonts.slice(0, SHARE_FONT_LIMIT),
  })
}
