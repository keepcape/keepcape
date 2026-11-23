import { fileIo } from '@kit.CoreFileKit'
import { util } from '@kit.ArkTS'
import { EdgeTtsAudioProvider } from './EdgeTtsAudioProvider'
import { TtsChunk, TtsEngineOptions, TtsUtterance, TtsVoice, readEngineOptions } from './TtsTypes'

const MAX_PRELOAD = 3
const AUDIO_TIMEOUT_MS = 180000
const STALL_TIMEOUT_MS = 12000

export interface AudioLoadListener {
  onSuccess: (utterance: TtsUtterance) => void
  onFail: (utterance: TtsUtterance, message: string) => void
}

const safeTextId = (textId: string): string => textId.toLowerCase().replace(/[^a-z0-9_-]/g, '_')

const readJson = (path: string): string => {
  const file = fileIo.openSync(path, fileIo.OpenMode.READ_ONLY)
  try {
    const stat = fileIo.statSync(path)
    if (stat.size <= 0) {
      return ''
    }
    const buffer = new ArrayBuffer(stat.size)
    const read = fileIo.readSync(file.fd, buffer)
    const count = read > 0 ? read : 0
    const bytes = new Uint8Array(buffer, 0, count > 0 ? count : stat.size)
    const decoder = util.TextDecoder.create('utf-8')
    return decoder.decodeToString(bytes)
  } finally {
    fileIo.closeSync(file)
  }
}

const writeBytes = (path: string, bytes: Uint8Array): boolean => {
  const slash = path.lastIndexOf('/')
  if (slash > 0) {
    try {
      fileIo.mkdirSync(path.substring(0, slash), true)
    } catch (_error) {
    }
  }
  const file = fileIo.openSync(path, fileIo.OpenMode.CREATE | fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.TRUNC)
  try {
    const copy = new Uint8Array(bytes.byteLength)
    copy.set(bytes)
    fileIo.writeSync(file.fd, copy.buffer)
  } finally {
    fileIo.closeSync(file)
  }
  try {
    return fileIo.statSync(path).size > 0
  } catch (_error) {
    return false
  }
}

const fileExists = (path: string): boolean => {
  try {
    const stat = fileIo.statSync(path)
    return stat.isFile() && stat.size > 0
  } catch (_error) {
    return false
  }
}

const removeFile = (path: string): void => {
  if (path.length === 0) {
    return
  }
  try {
    fileIo.unlinkSync(path)
  } catch (_error) {
  }
}

export class TtsFileHandler {
  private provider: EdgeTtsAudioProvider | null = null
  private cacheDir = ''
  private textsPath = ''
  private utterances: TtsUtterance[] = []
  private loaded = new Map<string, string>()
  private listener: AudioLoadListener | null = null
  private cacheToken = 0
  private caching = false
  private stopCaching = false
  private pending = false
  private startIndex = 0
  private lastProgress = 0

  constructor(listener: AudioLoadListener) {
    this.listener = listener
  }

  reset = (cacheDir: string, options: TtsEngineOptions | null): void => {
    let directory = cacheDir.trim()
    if (directory.length > 0 && !directory.endsWith('/')) {
      directory += '/'
    }
    this.cacheDir = directory
    if (this.provider == null) {
      this.provider = new EdgeTtsAudioProvider(readEngineOptions(options))
    }
  }

  resetProviderOptions = (options: TtsEngineOptions | null): void => {
    this.provider?.resetProviderOptions(readEngineOptions(options))
  }

  getVoices = async (): Promise<TtsVoice[]> => {
    if (this.provider == null) {
      return []
    }
    return this.provider.getVoices()
  }

  synthesizeClip = async (text: string, voiceName: string, lang: string): Promise<Uint8Array | null> => {
    if (this.provider == null) {
      return null
    }
    const result = await this.provider.synthesize(text, voiceName, lang)
    if (!result.success || result.audio == null || result.audio.byteLength === 0) {
      return null
    }
    return result.audio
  }

  getUtterance = (textsFilePath: string, textId: string): TtsUtterance | null => {
    this.ensureTexts(textsFilePath)
    if (this.utterances.length === 0) {
      return null
    }
    for (let index = 0; index < this.utterances.length; index++) {
      const item = this.utterances[index]
      if (item.textId === textId) {
        item.index = index
        return item
      }
    }
    const first = this.utterances[0]
    first.index = 0
    return first
  }

  getUtteranceByIndex = (index: number): TtsUtterance | null => {
    if (index < 0 || index >= this.utterances.length) {
      return null
    }
    const item = this.utterances[index]
    item.index = index
    return item
  }

  startCaching = (index: number): void => {
    if (this.utterances.length === 0 || index < 0 || index >= this.utterances.length) {
      return
    }
    if (this.loaded.size >= this.utterances.length) {
      return
    }
    this.startIndex = index
    this.pending = true
    this.lastProgress = Date.now()
    this.stopCaching = false
    if (this.caching) {
      if (Date.now() - this.lastProgress > STALL_TIMEOUT_MS) {
        this.cacheToken += 1
        this.caching = false
        this.stopCaching = false
        void this.runCache(this.cacheToken)
      }
      return
    }
    this.cacheToken += 1
    void this.runCache(this.cacheToken)
  }

  resetTextAudios = (): void => {
    this.cacheToken += 1
    this.stopCaching = true
    this.caching = false
    this.pending = false
    const paths = Array.from(this.loaded.values())
    this.loaded.clear()
    for (let index = 0; index < paths.length; index++) {
      removeFile(paths[index])
    }
  }

  dispose = async (): Promise<void> => {
    this.resetTextAudios()
    this.utterances = []
    this.textsPath = ''
    if (this.provider) {
      await this.provider.dispose()
      this.provider = null
    }
  }

  private ensureTexts = (textsFilePath: string): void => {
    if (textsFilePath.length === 0) {
      return
    }
    if (textsFilePath === this.textsPath && this.utterances.length > 0) {
      return
    }
    if (this.textsPath.length > 0 && this.textsPath !== textsFilePath) {
      removeFile(this.textsPath)
    }
    this.textsPath = textsFilePath
    this.resetTextAudios()
    this.loadUtterances(textsFilePath)
  }

  private loadUtterances = (path: string): void => {
    let json = ''
    try {
      json = readJson(path)
    } catch (_error) {
      this.utterances = []
      return
    }
    if (json.length === 0) {
      this.utterances = []
      return
    }
    try {
      const parsed = JSON.parse(json) as TtsUtterance[]
      this.utterances = parsed ?? []
    } catch (_error) {
      this.utterances = []
      return
    }
    if (this.utterances.length > 0) {
      this.utterances[this.utterances.length - 1].isLast = true
    }
  }

  private audioPath = (textId: string): string => {
    if (textId.length === 0 || this.cacheDir.length === 0) {
      return ''
    }
    return `${this.cacheDir}${safeTextId(textId)}.mp3`
  }

  private runCache = async (token: number): Promise<void> => {
    this.caching = true
    try {
      while (token === this.cacheToken && !this.stopCaching) {
        this.pending = false
        await this.cacheWindow(token)
        if (token !== this.cacheToken || this.stopCaching) {
          break
        }
        if (!this.pending || this.loaded.size >= this.utterances.length) {
          break
        }
      }
    } finally {
      if (token === this.cacheToken) {
        this.caching = false
      }
      if (!this.stopCaching && this.pending && this.loaded.size < this.utterances.length && token === this.cacheToken) {
        this.cacheToken += 1
        void this.runCache(this.cacheToken)
      }
    }
  }

  private cacheWindow = async (token: number): Promise<void> => {
    let index = this.startIndex
    const limit = index + MAX_PRELOAD
    while (token === this.cacheToken && !this.stopCaching && index >= 0 && index < this.utterances.length && index < limit) {
      if (index !== this.startIndex && index < this.startIndex) {
        index = this.startIndex
        continue
      }
      const source = this.utterances[index]
      const path = this.audioPath(source.textId)
      if (path.length === 0) {
        index += 1
        continue
      }
      const key = `${index}`
      const needs = !this.loaded.has(key) || !fileExists(path)
      if (needs && source.text.length > 0) {
        await this.generate(source, index, path, token)
      } else if (fileExists(path)) {
        source.audioUrl = path
        source.chunks = source.chunks ?? []
        this.loaded.set(key, path)
      }
      this.lastProgress = Date.now()
      index += 1
    }
  }

  private generate = async (source: TtsUtterance, index: number, path: string, token: number): Promise<void> => {
    if (this.provider == null) {
      this.listener?.onFail(source, 'AudioProvider is null')
      return
    }
    if (fileExists(path)) {
      source.audioUrl = path
      this.loaded.set(`${index}`, path)
      return
    }
    let timer: number = 0
    const result = await Promise.race([
      this.provider.synthesizeWithOptions(source.text),
      new Promise<null>((resolve: (value: null) => void) => {
        timer = setTimeout(() => resolve(null), AUDIO_TIMEOUT_MS)
      }),
    ])
    clearTimeout(timer)
    if (token !== this.cacheToken || this.stopCaching) {
      return
    }
    if (result == null) {
      source.audioUrl = ''
      this.listener?.onFail(source, `Timeout generating audio for textId: ${source.textId}`)
      return
    }
    if (!result.success || result.audio == null || result.audio.byteLength === 0 || !writeBytes(path, result.audio)) {
      source.audioUrl = ''
      source.chunks = []
      this.listener?.onFail(source, `Failed to generate audio for textId: ${source.textId}`)
      return
    }
    source.audioUrl = path
    source.chunks = result.chunks
    this.loaded.set(`${index}`, path)
    const original = this.utterances[index]
    if (original) {
      original.audioUrl = path
      original.chunks = result.chunks
      original.index = index
    }
    this.listener?.onSuccess(original ?? source)
  }
}
