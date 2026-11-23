export class TtsChunk {
  type: string = ''
  offset: number = 0
  duration: number = 0
  text: string = ''
}

export class TtsVoice {
  name: string = ''
  lang: string = ''
  displayName: string = ''
  voiceURI: string = ''
  isDefault: boolean = false
  gender: string = ''
  localeName: string = ''
}

export class TtsVoiceSettings {
  pitch: number = 1
  lang: string = ''
  voiceName: string = ''
}

export class TtsEngineOptions {
  name: string = ''
  title: string = ''
  edgeTtsUserAgent: string = ''
  voiceSettings: TtsVoiceSettings | null = null
}

export class TtsAudioResult {
  success: boolean = false
  description: string = ''
  audio: Uint8Array | null = null
  chunks: TtsChunk[] = []
}

export class TtsUtteranceExtra {
  url: string = ''
  offset: number = 0
  endOffset: number = 0
  pageNumber: number = 0
}

/** Queue item. Extra JSON fields stay on the parsed object and are sent back to JS. */
export class TtsUtterance {
  text: string = ''
  rawText: string = ''
  textId: string = ''
  textSourceId: string = ''
  audioUrl: string = ''
  filePath: string = ''
  isLast: boolean = false
  chunks: TtsChunk[] = []
  currentTime: number = 0
  index: number = 0
  extra: TtsUtteranceExtra | null = null
}

export class TtsCallArgs {
  engineName: string = ''
  cacheDir: string = ''
  ttsEngineOptions: TtsEngineOptions | null = null
  rate: number = -1
  volume: number = -1
  title: string = ''
  coverUrl: string = ''
  filePath: string = ''
  textId: string = ''
  action: string = ''
  text: string = ''
  voiceName: string = ''
  lang: string = ''
}

export class TtsAvailable {
  available: boolean = false
}

export class TtsVoicesResult {
  voices: TtsVoice[] = []
}

export class TtsClipResult {
  audioBase64: string = ''
  mimeType: string = 'audio/mpeg'
}

export class TtsPlayerStateResult {
  speaking: boolean = false
  paused: boolean = false
}

export class TtsPlayerEvent {
  state: string = ''
  utterance: TtsUtterance | null = null
}

export const cloneUtterance = (source: TtsUtterance | null): TtsUtterance | null => {
  if (source == null) {
    return null
  }
  try {
    return JSON.parse(JSON.stringify(source)) as TtsUtterance
  } catch (_error) {
    return source
  }
}

export const readEngineOptions = (value: TtsEngineOptions | null): TtsEngineOptions => {
  if (value == null) {
    return new TtsEngineOptions()
  }
  return value
}
