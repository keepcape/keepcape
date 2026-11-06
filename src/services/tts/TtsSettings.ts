import { getRandomId } from '@foxycape/core/kernal/common/uuid'
import type { TtsChunk } from './ITtsAudioProvider'

export class TtsSettings {
  static readonly TtsSettingsTableName = 'tts-settings'
  static readonly TtsEnginesTableName = 'tts-engines'
  static readonly TtsVoicesTableName = 'tts-voices'
  static readonly EdgeTtsEngineName = 'edge'

  autoSyncLocation?: boolean = true
  currentEngineName?: string
  rate = 1
  volume = 1
  highlightWord = true
}

export class TtsEngineOptions {
  constructor(
    public name: string,
    public title: string,
    public isCurrent: boolean,
    public extra?: TtsEngineExtraOptions,
  ) {
    this.voiceSettings = new VoiceSettings()
  }

  voiceSettings: VoiceSettings
  edgeTtsUserAgent?: string
  supportWordBoundary?: boolean
}

export class TtsEngineExtraOptions {
  secret: string
  region: string
  secretType: 'bearer' | 'subscription'
}

export class VoiceSettings {
  constructor() {
    this.lang = 'en-us'
    this.voiceName = 'en-US-AvaMultilingualNeural'
  }

  pitch = 1
  lang: string
  voiceName: string
  styleMap?: Map<string, string>
  roleMap?: Map<string, string>
}

export class SpeechLocation {
  constructor(
    public url: string,
    textOffset?: number | { element: Element; offset?: number },
  ) {
    this.url = url
    this.position = textOffset
  }

  position?: number | { element: Element; offset?: number }
}

export interface TtsVoice {
  isDefault: boolean
  lang: string
  displayName?: string
  name: string
  voiceURI: string
  styles?: string[]
  roles?: string[]
  gender?: string
  localeName?: string
}

export class Utterance {
  constructor(text: string, extra: UtteranceExtra) {
    this.text = text
    this.extra = extra
    this.textId = getRandomId(true)
  }

  readonly textId: string
  text: string
  rawText?: string
  textSourceId?: string
  extra: UtteranceExtra
  audio?: string | Blob | null
  chunks?: TtsChunk[]
  currentTime?: number
  filePath?: string
  isLast?: boolean
  isTranslationText?: boolean
}

export class UtteranceExtra {
  url?: string
  offset?: number
  endOffset?: number
  pageNumber?: number
}
