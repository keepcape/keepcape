import { http, webSocket } from '@kit.NetworkKit'
import { BusinessError } from '@kit.BasicServicesKit'
import { i18n } from '@kit.LocalizationKit'
import { generateSecMsGec, trustedClientToken } from './SecMsGec'
import { TtsAudioResult, TtsChunk, TtsEngineOptions, TtsVoice, TtsVoiceSettings } from './TtsTypes'

const CHROMIUM_FULL_VERSION = '155.0.4283.45'
const CHROMIUM_MAJOR = '155'
const OUTPUT_FORMAT = 'audio-24khz-48kbitrate-mono-mp3'
const DEFAULT_VOICE = 'en-US-AvaMultilingualNeural'
const DEFAULT_LANG = 'en-US'
const DEFAULT_USER_AGENT =
  `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROMIUM_MAJOR}.0.0.0 Safari/537.36 Edg/${CHROMIUM_MAJOR}.0.0.0`
const VOICES_URL =
  `https://speech.platform.bing.com/consumer/speech/synthesize/readaloud/voices/list?trustedclienttoken=${trustedClientToken()}`
const MAX_RETRIES = 2
const CONNECT_TIMEOUT_MS = 90000
const AUDIO_TIMEOUT_MS = 60000

class SynthEndpoint {
  host: string = ''
  url: string = ''
  subscriptionKey: boolean = false
}

class VoiceJson {
  ShortName: string = ''
  Locale: string = ''
  FriendlyName: string = ''
  Gender: string = ''
}

class MetaText {
  Text: string = ''
}

class MetaData {
  Offset: number = 0
  Duration: number = 0
  text: MetaText | null = null
}

class MetaItem {
  Type: string = ''
  Data: MetaData | null = null
}

class MetaMessage {
  Metadata: MetaItem[] = []
}

class PendingAudio {
  bytes: Uint8Array[] = []
  chunks: TtsChunk[] = []
  done: ((audio: Uint8Array, chunks: TtsChunk[]) => void) | null = null
  fail: ((message: string) => void) | null = null
  settled: boolean = false
}

const endpoints = (): SynthEndpoint[] => {
  const primary = new SynthEndpoint()
  primary.host = 'speech.platform.bing.com'
  primary.url = 'wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1'
  const fallback = new SynthEndpoint()
  fallback.host = 'api.msedgeservices.com'
  fallback.url = 'wss://api.msedgeservices.com/tts/cognitiveservices/websocket/v1'
  fallback.subscriptionKey = true
  return [primary, fallback]
}

const requestId = (): string => {
  const bytes = new Uint8Array(16)
  for (let index = 0; index < bytes.length; index++) {
    bytes[index] = Math.floor(Math.random() * 256)
  }
  let hex = ''
  const alphabet = '0123456789abcdef'
  for (let index = 0; index < bytes.length; index++) {
    hex += alphabet.charAt(bytes[index] >>> 4)
    hex += alphabet.charAt(bytes[index] & 0x0f)
  }
  return hex
}

const escapeXml = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const unescapeXml = (value: string): string =>
  value.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

const browserDate = (): string => {
  const date = new Date()
  const week = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  const pad = (value: number): string => (value < 10 ? `0${value}` : `${value}`)
  return `${week[date.getUTCDay()]}, ${pad(date.getUTCDate())} ${months[date.getUTCMonth()]} ${date.getUTCFullYear()} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())} GMT+0000 (Coordinated Universal Time)`
}

const speechConfig = (): string =>
  `X-Timestamp:${browserDate()}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n{\n    "context": {\n        "synthesis": {\n            "audio": {\n                "metadataoptions": {\n                    "sentenceBoundaryEnabled": "true",\n                    "wordBoundaryEnabled": "true"\n                },\n                "outputFormat": "${OUTPUT_FORMAT}"\n            }\n        }\n    }\n}\n`

const ssmlOf = (text: string, voice: string, lang: string): string =>
  `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xmlns:mstts="https://www.w3.org/2001/mstts" xml:lang="${lang}">\n    <voice name="${voice}">\n        <prosody pitch="+0Hz" rate="1.0" volume="100.0">\n            ${text}\n        </prosody>\n    </voice>\n</speak>`

const extractRequestId = (message: string): string => {
  const marker = 'X-RequestId:'
  const index = message.indexOf(marker)
  if (index < 0) {
    return ''
  }
  const start = index + marker.length
  const end = message.indexOf('\r\n', start)
  if (end <= start) {
    return ''
  }
  return message.substring(start, end).trim()
}

const parseMetadata = (message: string): TtsChunk | null => {
  const split = message.indexOf('\r\n\r\n')
  if (split < 0) {
    return null
  }
  let parsed: MetaMessage
  try {
    parsed = JSON.parse(message.substring(split + 4).trim()) as MetaMessage
  } catch (_error) {
    return null
  }
  const items = parsed.Metadata ?? []
  for (let index = 0; index < items.length; index++) {
    const item = items[index]
    if (item == null) {
      continue
    }
    if (item.Type !== 'WordBoundary' && item.Type !== 'SentenceBoundary') {
      continue
    }
    const data = item.Data
    if (data == null) {
      continue
    }
    const chunk = new TtsChunk()
    chunk.type = item.Type
    chunk.offset = data.Offset
    chunk.duration = data.Duration
    const spoken = data.text?.Text ?? ''
    chunk.text = unescapeXml(spoken)
    return chunk
  }
  return null
}

const concatBytes = (parts: Uint8Array[]): Uint8Array => {
  let total = 0
  for (let index = 0; index < parts.length; index++) {
    total += parts[index].byteLength
  }
  const merged = new Uint8Array(total)
  let offset = 0
  for (let index = 0; index < parts.length; index++) {
    merged.set(parts[index], offset)
    offset += parts[index].byteLength
  }
  return merged
}

const displayNameOf = (shortName: string): string => {
  const parts = shortName.split('-')
  const last = parts.length > 0 ? parts[parts.length - 1] : shortName
  return last.trim().replace('Neural', '')
}

const localeNameOf = (friendlyName: string): string => {
  if (friendlyName.length === 0) {
    return ''
  }
  const parts = friendlyName.split('-')
  if (parts.length <= 1) {
    return ''
  }
  return parts[parts.length - 1].trim()
}

const failed = (description: string): TtsAudioResult => {
  const result = new TtsAudioResult()
  result.success = false
  result.description = description
  return result
}

const delay = (ms: number): Promise<void> =>
  new Promise<void>((resolve: () => void) => {
    setTimeout(resolve, ms)
  })

export class EdgeTtsAudioProvider {
  private options: TtsEngineOptions = new TtsEngineOptions()
  private voices: TtsVoice[] = []
  private socket: webSocket.WebSocket | null = null
  private connecting: Promise<boolean> | null = null
  private disposed = false
  private epoch = 0
  private pending = new Map<string, PendingAudio>()

  constructor(options: TtsEngineOptions) {
    this.options = options
  }

  resetProviderOptions = (options: TtsEngineOptions): void => {
    this.options = options
  }

  getVoices = async (): Promise<TtsVoice[]> => {
    if (this.voices.length > 0) {
      return this.voices
    }
    const token = generateSecMsGec()
    const url = `${VOICES_URL}&Sec-MS-GEC=${token}&Sec-MS-GEC-Version=2-${CHROMIUM_FULL_VERSION}`
    const client = http.createHttp()
    try {
      const options: http.HttpRequestOptions = {
        method: http.RequestMethod.GET,
        header: { 'User-Agent': this.userAgent() },
        expectDataType: http.HttpDataType.STRING,
        connectTimeout: 60000,
        readTimeout: 60000,
      }
      const response = await client.request(url, options)
      const body = typeof response.result === 'string' ? response.result : ''
      if (response.responseCode < 200 || response.responseCode >= 300 || body.length === 0) {
        return []
      }
      const parsed = JSON.parse(body) as VoiceJson[]
      const voices: TtsVoice[] = []
      for (let index = 0; index < parsed.length; index++) {
        const item = parsed[index]
        if (item == null || !item.ShortName) {
          continue
        }
        const voice = new TtsVoice()
        voice.name = item.ShortName
        voice.lang = item.Locale ?? ''
        voice.voiceURI = ''
        voice.displayName = displayNameOf(item.ShortName)
        voice.localeName = localeNameOf(item.FriendlyName ?? '')
        voice.gender = item.Gender ?? ''
        voices.push(voice)
      }
      this.voices = voices
      return voices
    } catch (_error) {
      return []
    } finally {
      client.destroy()
    }
  }

  synthesize = async (text: string, voiceName: string, lang: string): Promise<TtsAudioResult> => {
    const spoken = text.trim()
    if (spoken.length === 0) {
      return failed('Text is empty')
    }
    const voice = await this.resolveVoice(voiceName, lang)
    const ssml = ssmlOf(escapeXml(spoken), voice.name, voice.lang)
    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
      if (this.disposed) {
        return failed('Provider disposed')
      }
      try {
        const connected = await this.ensureConnected()
        if (!connected) {
          if (attempt < MAX_RETRIES - 1) {
            this.invalidate()
            await delay(Math.min(1000 << attempt, 4000))
            continue
          }
          return failed('Failed to connect to WebSocket')
        }
        const audio = await this.requestAudio(ssml)
        if (audio.bytes.byteLength === 0) {
          return failed('Received empty audio data')
        }
        const result = new TtsAudioResult()
        result.success = true
        result.audio = audio.bytes
        result.chunks = audio.chunks
        return result
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Could not synthesize audio'
        if (attempt < MAX_RETRIES - 1 && !this.disposed && this.recoverable(message)) {
          this.invalidate()
          await delay(Math.min(1000 << attempt, 4000))
          continue
        }
        return failed(message)
      }
    }
    return failed('Could not synthesize audio')
  }

  synthesizeWithOptions = async (text: string): Promise<TtsAudioResult> => {
    const settings = this.options.voiceSettings ?? new TtsVoiceSettings()
    return this.synthesize(text, settings.voiceName ?? '', settings.lang ?? '')
  }

  dispose = async (): Promise<void> => {
    this.disposed = true
    this.epoch += 1
    this.connecting = null
    this.failPending('Provider disposed')
    const socket = this.socket
    this.socket = null
    if (socket) {
      try {
        socket.close()
      } catch (_error) {
      }
    }
  }

  private userAgent = (): string => {
    const custom = this.options.edgeTtsUserAgent ?? ''
    return custom.length > 0 ? custom : DEFAULT_USER_AGENT
  }

  private resolveVoice = async (requestedVoice: string, requestedLang: string): Promise<TtsVoice> => {
    const voice = new TtsVoice()
    if (requestedVoice.length > 0) {
      voice.name = requestedVoice
      voice.lang = requestedLang.length > 0 ? requestedLang : DEFAULT_LANG
      return voice
    }
    const voices = await this.getVoices()
    let deviceLang = DEFAULT_LANG
    try {
      deviceLang = i18n.System.getSystemLanguage().replace('_', '-')
    } catch (_error) {
      deviceLang = DEFAULT_LANG
    }
    for (let index = 0; index < voices.length; index++) {
      const item = voices[index]
      if (item.lang.length > 0 && item.lang.toLowerCase() === deviceLang.toLowerCase()) {
        return item
      }
    }
    voice.name = DEFAULT_VOICE
    voice.lang = DEFAULT_LANG
    return voice
  }

  private recoverable = (message: string): boolean => {
    const text = message.toLowerCase()
    return text.includes('websocket') || text.includes('connection') || text.includes('timeout') || text.includes('connect')
  }

  private ensureConnected = async (): Promise<boolean> => {
    if (this.disposed) {
      return false
    }
    if (this.socket != null) {
      return true
    }
    if (this.connecting != null) {
      return this.connecting
    }
    this.epoch += 1
    const epoch = this.epoch
    const pending = this.connect(epoch, 0)
    this.connecting = pending
    try {
      return await pending
    } finally {
      if (this.connecting === pending) {
        this.connecting = null
      }
    }
  }

  private connect = async (epoch: number, endpointIndex: number): Promise<boolean> => {
    const list = endpoints()
    if (endpointIndex >= list.length || this.disposed || epoch !== this.epoch) {
      return false
    }
    const endpoint = list[endpointIndex]
    const token = generateSecMsGec()
    let url = `${endpoint.url}?TrustedClientToken=${trustedClientToken()}&Sec-MS-GEC=${token}&Sec-MS-GEC-Version=2-${CHROMIUM_FULL_VERSION}&ConnectionId=${requestId()}`
    if (endpoint.subscriptionKey) {
      url += `&Ocp-Apim-Subscription-Key=${trustedClientToken()}`
    }
    const opened = await this.openSocket(url, epoch)
    if (opened) {
      return true
    }
    if (this.disposed || epoch !== this.epoch) {
      return false
    }
    return this.connect(epoch, endpointIndex + 1)
  }

  private openSocket = (url: string, epoch: number): Promise<boolean> => {
    return new Promise<boolean>((resolve: (value: boolean) => void) => {
      let settled = false
      let closing = false
      const finish = (ok: boolean): void => {
        if (settled) {
          return
        }
        settled = true
        resolve(ok)
      }
      const socket = webSocket.createWebSocket()
      let timer = 0
      const abandon = (): void => {
        if (closing) {
          return
        }
        closing = true
        clearTimeout(timer)
        if (this.socket === socket) {
          this.socket = null
        }
        try {
          socket.close()
        } catch (_error) {
        }
        this.failPending('WebSocket connection closed')
        finish(false)
      }
      timer = setTimeout(() => {
        abandon()
      }, CONNECT_TIMEOUT_MS)
      socket.on('message', (_error: BusinessError, value: string | ArrayBuffer) => {
        this.onMessage(value)
      })
      socket.on('close', () => {
        abandon()
      })
      socket.on('error', () => {
        abandon()
      })
      socket.on('open', () => {
        if (closing) {
          return
        }
        if (this.disposed || epoch !== this.epoch) {
          abandon()
          return
        }
        socket.send(speechConfig()).then((sent: boolean) => {
          if (closing) {
            return
          }
          clearTimeout(timer)
          if (!sent || this.disposed || epoch !== this.epoch) {
            abandon()
            return
          }
          this.socket = socket
          finish(true)
        }).catch(() => {
          abandon()
        })
      })
      const options: webSocket.WebSocketRequestOptions = {
        header: { 'User-Agent': this.userAgent() },
      }
      socket.connect(url, options, (error: BusinessError) => {
        if (error) {
          abandon()
        }
      })
    })
  }

  private onMessage = (value: string | ArrayBuffer): void => {
    if (typeof value === 'string') {
      this.onText(value)
      return
    }
    this.onBinary(new Uint8Array(value))
  }

  private onText = (message: string): void => {
    const id = extractRequestId(message)
    if (id.length === 0) {
      return
    }
    const pending = this.pending.get(id)
    if (pending == null || pending.settled) {
      return
    }
    if (message.includes('Path:audio.metadata')) {
      const chunk = parseMetadata(message)
      if (chunk != null) {
        pending.chunks.push(chunk)
      }
    }
    if (message.includes('Path:turn.end')) {
      pending.settled = true
      this.pending.delete(id)
      const audio = concatBytes(pending.bytes)
      if (pending.done) {
        pending.done(audio, pending.chunks)
      }
    }
  }

  private onBinary = (buffer: Uint8Array): void => {
    if (buffer.byteLength < 2) {
      return
    }
    const headerLength = (buffer[0] << 8) | buffer[1]
    if (buffer.byteLength <= headerLength + 2) {
      return
    }
    const header = buffer.subarray(2, 2 + headerLength)
    let headerText = ''
    for (let index = 0; index < header.length; index++) {
      headerText += String.fromCharCode(header[index])
    }
    if (!headerText.includes('Path:audio')) {
      return
    }
    const id = extractRequestId(headerText)
    const pending = this.pending.get(id)
    if (pending == null || pending.settled) {
      return
    }
    pending.bytes.push(buffer.subarray(2 + headerLength))
  }

  private requestAudio = (ssml: string): Promise<SynthPayload> => {
    return new Promise<SynthPayload>((resolve: (value: SynthPayload) => void, reject: (reason: Error) => void) => {
      const id = requestId()
      const pending = new PendingAudio()
      const timer = setTimeout(() => {
        if (pending.settled) {
          return
        }
        pending.settled = true
        this.pending.delete(id)
        reject(new Error('WebSocket audio timeout'))
      }, AUDIO_TIMEOUT_MS)
      pending.done = (_audio: Uint8Array, chunks: TtsChunk[]) => {
        clearTimeout(timer)
        const result = new SynthPayload()
        result.bytes = concatBytes(pending.bytes)
        result.chunks = chunks
        resolve(result)
      }
      pending.fail = (message: string) => {
        clearTimeout(timer)
        reject(new Error(message))
      }
      this.pending.set(id, pending)
      const socket = this.socket
      if (socket == null) {
        pending.settled = true
        this.pending.delete(id)
        clearTimeout(timer)
        reject(new Error('WebSocket not ready'))
        return
      }
      const frame = `X-RequestId:${id}\r\nContent-Type:application/ssml+xml\r\nPath:ssml\r\n\r\n${ssml.trim()}`
      socket.send(frame).then((sent: boolean) => {
        if (!sent) {
          pending.settled = true
          this.pending.delete(id)
          clearTimeout(timer)
          reject(new Error('WebSocket send failed'))
        }
      }).catch(() => {
        pending.settled = true
        this.pending.delete(id)
        clearTimeout(timer)
        reject(new Error('WebSocket send failed'))
      })
    })
  }

  private invalidate = (): void => {
    this.epoch += 1
    this.connecting = null
    const socket = this.socket
    this.socket = null
    if (socket) {
      try {
        socket.close()
      } catch (_error) {
      }
    }
    this.failPending('WebSocket connection closed')
  }

  private failPending = (message: string): void => {
    const ids = Array.from(this.pending.keys())
    for (let index = 0; index < ids.length; index++) {
      const item = this.pending.get(ids[index])
      this.pending.delete(ids[index])
      if (item != null && !item.settled && item.fail) {
        item.settled = true
        item.fail(message)
      }
    }
  }
}

class SynthPayload {
  bytes: Uint8Array = new Uint8Array(0)
  chunks: TtsChunk[] = []
}
