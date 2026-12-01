export type ShareResultKind = 'translate' | 'explain' | 'lookup'

export type ShareCardTheme =
  | 'light'
  | 'sand'
  | 'slate'
  | 'indigo'
  | 'dark'

export type ShareCardDraft = {
  sourceText: string
  bookTitle: string
  resultKind: ShareResultKind | null
  resultText: string
  comment?: string
  imageUrl?: string
}

export type ShareFontChoice = {
  name: string
  title: string
  family: string
}

export type ShareCardPrefs = {
  theme: ShareCardTheme
  showQr: boolean
  fontName: string
  recentFonts: ShareFontChoice[]
}
