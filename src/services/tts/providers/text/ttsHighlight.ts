export const TTS_TYPE = 'tts'
export const TTS_WORD_TYPE = 'tts-word'
export const TTS_HIGHLIGHT_TYPES = [TTS_TYPE, TTS_WORD_TYPE]
export const TTS_HIT_CLASS = 'keepcape-tts-hit'
export const TTS_WORD_CLASS = 'keepcape-tts-word'
export const TTS_STYLE_ID = 'keepcape-tts-styles'

export const TTS_HIGHLIGHT_CSS = [
  `.${TTS_HIT_CLASS}{background:rgba(255,150,50,0.2) !important;color:inherit !important;border-radius:2px;}`,
  `.${TTS_WORD_CLASS}{background:rgba(255,150,50,0.5) !important;color:inherit !important;border-radius:2px;}`,
].join('')
