import { util } from '@kit.ArkTS'
import { AppWindowHost } from '../host/AppWindowHost'
import { TtsFileHandler } from './TtsFileHandler'
import { TtsAudioPlayer } from './TtsAudioPlayer'
import {
  TtsAvailable,
  TtsCallArgs,
  TtsClipResult,
  TtsEngineOptions,
  TtsPlayerEvent,
  TtsPlayerStateResult,
  TtsUtterance,
  TtsVoicesResult,
  cloneUtterance,
  readEngineOptions,
} from './TtsTypes'

const LOADING_RETRY_MAX = 6
const LOADING_RETRY_MS = 350

class PendingNotify {
  state: string = ''
  utterance: TtsUtterance | null = null
  at: number = 0
}

const filePathOf = (path: string): string => {
  if (path.startsWith('file://')) {
    return path.substring(7)
  }
  return path
}

const encodeBase64 = (bytes: Uint8Array): string => {
  const helper = new util.Base64Helper()
  return helper.encodeToStringSync(bytes)
}

export class HarmonyTextToSpeech {
  private static sharedInstance: HarmonyTextToSpeech | null = null
  private readonly files: TtsFileHandler
  private readonly player: TtsAudioPlayer
  private playing: TtsUtterance | null = null
  private playingIndex = -1
  private title = 'Keepcape'
  private coverUrl = ''
  private loadingToken = 0
  private foreground = true
  private pending = new Map<string, PendingNotify>()
  private options: TtsEngineOptions = new TtsEngineOptions()
  private live = true

  private constructor() {
    this.files = new TtsFileHandler({
      onSuccess: (utterance: TtsUtterance) => {
        this.onAudioReady(utterance)
      },
      onFail: (utterance: TtsUtterance) => {
        this.onAudioFailed(utterance)
      },
    })
    this.player = new TtsAudioPlayer({
      onState: (state: string) => {
        this.onPlayerState(state)
      },
      onTime: (positionMs: number) => {
        this.onTime(positionMs)
      },
      onSession: (action: string) => {
        this.onSession(action)
      },
    })
  }

  static shared = (): HarmonyTextToSpeech => {
    if (HarmonyTextToSpeech.sharedInstance == null) {
      HarmonyTextToSpeech.sharedInstance = new HarmonyTextToSpeech()
    }
    return HarmonyTextToSpeech.sharedInstance
  }

  setForeground = (foreground: boolean): void => {
    const wasForeground = this.foreground
    this.foreground = foreground
    if (!wasForeground && foreground) {
      this.flushPending()
    }
  }

  initialize = (args: TtsCallArgs): TtsAvailable => {
    const context = AppWindowHost.abilityContext
    if (context) {
      this.player.bindContext(context)
    }
    this.options = readEngineOptions(args.ttsEngineOptions)
    this.files.reset(filePathOf(args.cacheDir), this.options)
    const result = new TtsAvailable()
    result.available = true
    return result
  }

  getVoices = async (): Promise<TtsVoicesResult> => {
    const result = new TtsVoicesResult()
    result.voices = await this.files.getVoices()
    return result
  }

  changeOptions = (args: TtsCallArgs): void => {
    this.options = readEngineOptions(args.ttsEngineOptions)
    this.files.resetProviderOptions(this.options)
  }

  setSettings = async (args: TtsCallArgs): Promise<void> => {
    if (args.rate >= 0) {
      await this.player.setRate(args.rate)
    }
    if (args.volume >= 0) {
      await this.player.setVolume(args.volume)
    }
  }

  setMetadata = async (args: TtsCallArgs): Promise<void> => {
    if (args.title.length > 0) {
      this.title = args.title
    }
    this.coverUrl = filePathOf(args.coverUrl)
    await this.player.setMetadata(this.title, this.coverUrl, this.playing?.text ?? '')
  }

  startPlay = async (args: TtsCallArgs): Promise<void> => {
    const path = filePathOf(args.filePath)
    const textId = args.textId
    if (path.length === 0 || textId.length === 0) {
      throw new Error('Missing required parameters')
    }
    this.live = false
    await this.player.stopAndWait()
    this.live = true
    this.files.resetTextAudios()
    this.playingIndex = -1
    this.loadingToken += 1
    const utterance = this.files.getUtterance(path, textId)
    this.playing = utterance
    await this.checkPlay(utterance)
  }

  action = async (action: string): Promise<void> => {
    if (action === 'pause') {
      await this.pause()
      return
    }
    if (action === 'resume') {
      await this.resume()
      return
    }
    if (action === 'stop') {
      await this.stop()
    }
  }

  getState = (): TtsPlayerStateResult => {
    const result = new TtsPlayerStateResult()
    result.speaking = this.player.speaking
    result.paused = this.player.paused
    return result
  }

  synthesizeClip = async (args: TtsCallArgs): Promise<TtsClipResult> => {
    const spoken = args.text.trim()
    if (spoken.length === 0) {
      throw new Error('Text is empty')
    }
    const audio = await this.files.synthesizeClip(spoken, args.voiceName, args.lang)
    if (audio == null || audio.byteLength === 0) {
      throw new Error('Could not synthesize audio')
    }
    const result = new TtsClipResult()
    result.audioBase64 = encodeBase64(audio)
    result.mimeType = 'audio/mpeg'
    return result
  }

  dispose = async (): Promise<void> => {
    await this.stop()
    await this.files.dispose()
    await this.player.release()
  }

  private pause = async (): Promise<void> => {
    await this.player.pause()
  }

  private resume = async (): Promise<void> => {
    await this.player.resume()
  }

  private stop = async (): Promise<void> => {
    this.loadingToken += 1
    this.live = false
    await this.player.stopAndWait()
    this.live = true
    this.files.resetTextAudios()
    this.notify('stop', this.playing)
    this.playing = null
    this.playingIndex = -1
  }

  private playPrevious = async (): Promise<void> => {
    const utterance = this.files.getUtteranceByIndex(this.playingIndex - 1)
    if (utterance == null) {
      return
    }
    this.playing = utterance
    await this.checkPlay(utterance)
  }

  private playNext = async (): Promise<void> => {
    const utterance = this.files.getUtteranceByIndex(this.playingIndex + 1)
    if (utterance == null) {
      return
    }
    this.playing = utterance
    await this.checkPlay(utterance)
  }

  private checkPlay = async (utterance: TtsUtterance | null): Promise<void> => {
    if (utterance == null) {
      return
    }
    if (this.playingIndex !== utterance.index) {
      this.files.startCaching(utterance.index)
    }
    this.playingIndex = utterance.index
    this.playing = utterance
    await this.player.setMetadata(this.title, this.coverUrl, utterance.text ?? '')
    if (utterance.audioUrl.length > 0) {
      this.loadingToken += 1
      await this.player.playFile(utterance.audioUrl)
      return
    }
    this.notify('loading', utterance)
    this.scheduleLoading(utterance, 1, this.loadingToken + 1)
  }

  private scheduleLoading = (utterance: TtsUtterance, attempt: number, token: number): void => {
    this.loadingToken = token
    setTimeout(() => {
      if (token !== this.loadingToken) {
        return
      }
      if (attempt > LOADING_RETRY_MAX) {
        return
      }
      if (this.playing == null || this.playing.textId !== utterance.textId) {
        return
      }
      const latest = this.files.getUtteranceByIndex(utterance.index)
      if (latest != null && latest.audioUrl.length > 0) {
        this.playing = latest
        void this.checkPlay(latest)
        return
      }
      this.scheduleLoading(utterance, attempt + 1, token)
    }, LOADING_RETRY_MS)
  }

  private onAudioReady = (utterance: TtsUtterance): void => {
    if (this.playing == null || this.playing.textId !== utterance.textId) {
      return
    }
    if (utterance.audioUrl.length > 0) {
      void this.checkPlay(utterance)
      return
    }
    void this.skip(utterance)
  }

  private onAudioFailed = (utterance: TtsUtterance): void => {
    if (this.playing == null || this.playing.textId !== utterance.textId) {
      return
    }
    void this.skip(utterance)
  }

  private skip = async (utterance: TtsUtterance): Promise<void> => {
    this.notify('end', utterance)
    await this.playNext()
  }

  private onPlayerState = (state: string): void => {
    if (!this.live) {
      return
    }
    if (state === 'end') {
      const finished = this.playing
      this.notify('end', finished)
      void this.playNext()
      return
    }
    this.notify(state, this.playing)
  }

  private onTime = (positionMs: number): void => {
    if (this.playing == null) {
      return
    }
    const snapshot = cloneUtterance(this.playing)
    if (snapshot == null) {
      return
    }
    snapshot.currentTime = positionMs / 1000
    this.notify('timeupdate', snapshot)
  }

  private onSession = (action: string): void => {
    if (action === 'pause') {
      void this.pause()
      return
    }
    if (action === 'resume') {
      void this.resume()
      return
    }
    if (action === 'next') {
      void this.playNext()
      return
    }
    if (action === 'previous') {
      void this.playPrevious()
    }
  }

  private notify = (state: string, utterance: TtsUtterance | null): void => {
    const payload = cloneUtterance(utterance)
    if (!this.foreground) {
      const pending = new PendingNotify()
      pending.state = state
      pending.utterance = payload
      pending.at = Date.now()
      this.pending.set(state, pending)
      return
    }
    this.emit(state, payload)
  }

  private flushPending = (): void => {
    const items: PendingNotify[] = []
    const keys = Array.from(this.pending.keys())
    for (let index = 0; index < keys.length; index++) {
      const item = this.pending.get(keys[index])
      if (item) {
        items.push(item)
      }
    }
    this.pending.clear()
    items.sort((left: PendingNotify, right: PendingNotify) => left.at - right.at)
    for (let index = 0; index < items.length; index++) {
      this.emit(items[index].state, items[index].utterance)
    }
  }

  private emit = (state: string, utterance: TtsUtterance | null): void => {
    const event = new TtsPlayerEvent()
    event.state = state
    event.utterance = utterance
    AppWindowHost.emit('ttsPlayerStateChanged', event)
  }
}

export const setTtsAppForeground = (foreground: boolean): void => {
  HarmonyTextToSpeech.shared().setForeground(foreground)
}

export const readTtsArgs = (value: Object | null): TtsCallArgs => {
  if (value == null) {
    return new TtsCallArgs()
  }
  return value as TtsCallArgs
}
