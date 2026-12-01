import type { IEventEmitter, INotifier } from '@foxycape/core/kernal'
import { removeCJCharWhitespace } from '@foxycape/core/kernal/common/text'
import type { IKVStorage } from '@/storage/IKVStorage'
import type { ITextToSpeech } from './ITextToSpeech'
import type { ITextToSpeechHost } from './ITextToSpeechHost'
import { TtsAudioErrorCode, type ITtsAudioProvider, type TtsAudioResult } from './ITtsAudioProvider'
import type { ITtsPlayer, TtsPlayOptions, TtsPlayerEventMap } from './ITtsPlayer'
import type { ITtsTextProvider } from './ITtsTextProvider'
import {
  bindTtsMediaSession,
  resolveTtsPlaybackState,
  updateTtsMediaSession,
  type TtsNowPlaying,
} from './mediaSession'
import { TtsEventNames } from './TtsEventNames'
import { TtsSettings, VoiceSettings, type TtsVoice, type Utterance } from './TtsSettings'

export class TextToSpeech implements ITextToSpeech {
  private readonly storage: IKVStorage
  private readonly notifier: INotifier
  private readonly getText: (key: string, defaultText: string) => string
  private ttsSettings = new TtsSettings()
  private ttsTextProvider?: ITtsTextProvider
  private ttsAudioProvider?: ITtsAudioProvider
  private ttsPlayer?: ITtsPlayer
  private readonly currentEvents: IEventEmitter
  private playingUtterance?: Utterance
  private texts: Utterance[] = []
  private voiceConfigVersion = 0
  private voiceAbortController = new AbortController()
  private readonly playerEventListeners: {
    [K in keyof TtsPlayerEventMap]?: (e: TtsPlayerEventMap[K]) => void
  } = {}
  private readonly currentPlayers: ITtsPlayer[]
  private continuePlayBarrier: Promise<void> = Promise.resolve()
  private readonly currentAudioProviders: ITtsAudioProvider[]
  private isInitialize = false
  private currentIsLoading = false
  private currentIsVisible = false
  private awaitingOutput = false
  private playSession = 0
  private acceptNativeLoading = false
  private audioFailureNotified = false
  private nowPlaying: TtsNowPlaying = {}
  private unbindMediaSession = bindTtsMediaSession({
    play: () => this.resume(),
    pause: () => this.pause(),
    stop: () => this.cancel(),
  })

  constructor(host: ITextToSpeechHost) {
    this.storage = host.storage
    this.currentEvents = host.events
    this.notifier = host.notifier
    this.getText = host.getText
    this.currentAudioProviders = host.audioProviders
    this.currentPlayers = host.players
  }

  private bindPlayerEvents = (ttsPlayer: ITtsPlayer) => {
    this.playerEventListeners.start = async (e) => {
      const canUpdate = this.canUpdateSpeech()
      if (canUpdate) {
        this.playingUtterance = e.utterance
      }
      this.releaseStartupLoading()
      if (!canUpdate) {
        return
      }
      this.events.emit(TtsEventNames.SpeechStart, e)
      this.syncMediaSession()
      await this.ttsTextProvider?.highlight(e.utterance!)
      if (!this.canUpdateSpeech()) {
        await this.ttsTextProvider?.clearHighlights()
        return
      }
      if (this.ttsSettings.autoSyncLocation && e.utterance) {
        await this.ttsTextProvider?.syncLocation(e.utterance)
      }
      if (!this.isNativePlayer()) {
        await this.preload(3)
      }
    }
    this.playerEventListeners.pause = (e) => {
      this.events.emit(TtsEventNames.SpeechPause, e)
      this.syncMediaSession()
    }
    this.playerEventListeners.end = async (e) => {
      if (!this.canUpdateSpeech()) {
        return
      }
      const index = this.texts.findIndex((x) => x.textId === e.utterance?.textId)
      if (index >= 0) {
        this.texts.splice(index, 1)
      }
      if (e.utterance) {
        await this.ttsTextProvider?.removeHighlight(e.utterance)
      }
      if (this.texts.length > 0) {
        if (!this.isNativePlayer()) {
          await this.continuePlay()
        }
        return
      }
      this.acceptNativeLoading = false
      this.releaseStartupLoading()
      await this.audioProvider?.dispose()
      this.events.emit(TtsEventNames.SpeechEnd, { pendingLength: 0 })
      this.syncMediaSession()
    }
    this.playerEventListeners.cancel = async () => {
      this.playSession += 1
      this.acceptNativeLoading = false
      this.awaitingOutput = false
      this.currentIsVisible = false
      this.setLoading(false)
      await this.clearTexts()
      this.events.emit(TtsEventNames.SpeechCanceled, this)
      this.syncMediaSession()
    }
    this.playerEventListeners.error = async (e) => {
      if (!this.canUpdateSpeech()) {
        this.acceptNativeLoading = false
        this.releaseStartupLoading()
        return
      }
      const index = this.texts.findIndex((x) => x.textId === e.utterance?.textId)
      if (index >= 0) {
        this.texts.splice(index, 1)
      }
      if (e.utterance) {
        await this.ttsTextProvider?.removeHighlight(e.utterance)
      }
      const nativeWillContinue = this.isNativePlayer() && this.texts.length > 0
      if (!nativeWillContinue) {
        this.acceptNativeLoading = false
      }
      this.releaseStartupLoading()
      if (this.texts.length > 0) {
        if (!this.isNativePlayer()) {
          await this.preload(1)
          await this.continuePlay()
        }
        return
      }
      await this.audioProvider?.dispose()
      this.events.emit(TtsEventNames.SpeechException, e)
    }
    this.playerEventListeners.loading = () => {
      if (!this.acceptNativeLoading || this.ttsPlayer?.speaking || this.ttsPlayer?.paused) {
        return
      }
      this.awaitingOutput = true
      if (!this.loading) {
        this.setLoading(true)
      }
    }
    this.playerEventListeners.timeupdate = async (e) => {
      if (!this.canUpdateSpeech()) {
        return
      }
      if (!e.utterance || e.utterance.textSourceId !== this.ttsTextProvider?.instanceId) {
        return
      }
      e.utterance.currentTime = e.currentTime
      await this.ttsTextProvider?.highlight(e.utterance)
      if (!this.canUpdateSpeech()) {
        await this.ttsTextProvider?.clearHighlights()
        return
      }
      if (this.ttsSettings.autoSyncLocation) {
        await this.ttsTextProvider?.syncLocation(e.utterance)
      }
    }

    ttsPlayer.addEventListener('start', this.playerEventListeners.start)
    ttsPlayer.addEventListener('pause', this.playerEventListeners.pause)
    ttsPlayer.addEventListener('end', this.playerEventListeners.end)
    ttsPlayer.addEventListener('cancel', this.playerEventListeners.cancel!)
    ttsPlayer.addEventListener('error', this.playerEventListeners.error)
    ttsPlayer.addEventListener('timeupdate', this.playerEventListeners.timeupdate)
    const onLoading = this.playerEventListeners.loading
    if (onLoading) {
      ttsPlayer.addEventListener('loading', onLoading)
    }
  }

  private unbindPlayerEvents = (ttsPlayer: ITtsPlayer) => {
    const keys: Array<keyof TtsPlayerEventMap> = ['start', 'pause', 'end', 'cancel', 'error', 'timeupdate', 'loading']
    for (const key of keys) {
      const listener = this.playerEventListeners[key]
      if (listener) {
        ttsPlayer.removeEventListener(key, listener as (e: TtsPlayerEventMap[typeof key]) => void)
        delete this.playerEventListeners[key]
      }
    }
  }

  private restoreSettings = (stored: TtsSettings | null): TtsSettings => {
    const next = new TtsSettings()
    if (!stored) {
      return next
    }
    next.autoSyncLocation = stored.autoSyncLocation ?? true
    next.currentEngineName = stored.currentEngineName
    next.rate = stored.rate ?? 1
    next.volume = stored.volume ?? 1
    next.highlightWord = stored.highlightWord ?? true
    return next
  }

  private ensureInitialize = async () => {
    if (this.isInitialize) {
      return
    }
    this.isInitialize = true
    const stored = await this.storage.get<TtsSettings>(TtsSettings.TtsSettingsTableName, 'default')
    this.ttsSettings = this.restoreSettings(stored)
    let currentAudioProvider = this.audioProviders.find((x) => x.name === this.ttsSettings.currentEngineName)
    if (!currentAudioProvider) {
      currentAudioProvider = this.audioProviders.find((x) => x.type === 'online')
    }
    if (!currentAudioProvider) {
      currentAudioProvider = this.audioProviders[0]
    }
    await this.setAudioProvider(currentAudioProvider)
  }

  get isSupport(): boolean {
    return this.audioProviders.length > 0
  }

  get events(): IEventEmitter {
    return this.currentEvents
  }

  get settings(): TtsSettings {
    return this.ttsSettings
  }

  get voiceSettings(): VoiceSettings {
    return this.audioProvider?.options?.voiceSettings ?? new VoiceSettings()
  }

  changeSettings = async (settings: TtsSettings) => {
    this.ttsSettings = settings
    await this.storage.set(TtsSettings.TtsSettingsTableName, 'default', settings)
  }

  private internalChangeSettings = async (
    ttsSettings: TtsSettings,
    voiceSettings: VoiceSettings,
    replay?: boolean,
  ) => {
    await this.ensureInitialize()
    if (this.ttsPlayer) {
      await this.ttsPlayer.setSettings(ttsSettings, voiceSettings)
    }
    if (this.audioProvider) {
      const options = this.audioProvider.options
      options.voiceSettings = voiceSettings
      await this.audioProvider.changeOptions(options)
    }
    if (replay) {
      await this.resetTextAudios()
      await this.play({ forcePlay: true, reserveTexts: true })
    }
  }

  changeTtsTextProvider = async (provider: ITtsTextProvider) => {
    if (!provider) {
      return
    }
    await this.ensureInitialize()
    if (this.ttsTextProvider) {
      if (this.ttsTextProvider === provider) {
        return
      }
      if (this.ttsTextProvider.instanceId === provider.instanceId) {
        this.ttsTextProvider = provider
        return
      }
      await this.ttsTextProvider.dispose()
    }
    await this.clearTexts()
    this.ttsTextProvider = provider
  }

  get textProvider(): ITtsTextProvider | undefined {
    return this.ttsTextProvider
  }

  changeAudioProvider = async (provider: ITtsAudioProvider) => {
    await this.ensureInitialize()
    await this.setAudioProvider(provider, true)
  }

  private setAudioProvider = async (provider: ITtsAudioProvider | undefined, replay?: boolean) => {
    if (!provider) {
      return
    }
    await this.ttsAudioProvider?.dispose()
    await this.resetTextAudios()
    this.ttsAudioProvider = provider
    this.ttsSettings.currentEngineName = provider.name
    await this.changeSettings(this.ttsSettings)

    const player =
      provider.type === 'builtin'
        ? this.currentPlayers.find((x) => x.type === 'builtin')
        : this.currentPlayers.find((x) => x.type !== 'builtin')
    if (player && this.ttsPlayer !== player) {
      await this.changePlayer(player)
    }

    if (replay) {
      await this.play({ forcePlay: true, reserveTexts: true })
    }
  }

  changePlayer = async (player: ITtsPlayer) => {
    await this.ensureInitialize()
    await this.resetTextAudios()
    if (this.ttsPlayer) {
      this.unbindPlayerEvents(this.ttsPlayer)
      await this.ttsPlayer.dispose()
    }
    this.ttsPlayer = player
    if (this.ttsPlayer) {
      this.bindPlayerEvents(player)
    }
  }

  get audioProviders() {
    return this.currentAudioProviders
  }

  get audioProvider() {
    return this.ttsAudioProvider
  }

  getVoices = async (): Promise<TtsVoice[]> => {
    await this.ensureInitialize()
    return (await this.ttsAudioProvider?.getVoices()) ?? []
  }

  setVoice = async (voiceName: string, lang: string) => {
    const voiceSettings = this.voiceSettings
    voiceSettings.voiceName = voiceName
    voiceSettings.lang = lang
    await this.internalChangeSettings(this.ttsSettings, voiceSettings, true)
  }

  setStyle = async (val: string) => {
    const voiceSettings = this.voiceSettings
    const styleMap = voiceSettings.styleMap ?? new Map<string, string>()
    styleMap.set(voiceSettings.voiceName, val)
    voiceSettings.styleMap = styleMap
    await this.internalChangeSettings(this.ttsSettings, voiceSettings, true)
  }

  setRole = async (val: string) => {
    const voiceSettings = this.voiceSettings
    const roleMap = voiceSettings.roleMap ?? new Map<string, string>()
    roleMap.set(voiceSettings.voiceName, val)
    voiceSettings.roleMap = roleMap
    await this.internalChangeSettings(this.ttsSettings, voiceSettings, true)
  }

  toggleAutoSyncLocation = async (val?: boolean) => {
    this.ttsSettings.autoSyncLocation = val
    await this.changeSettings(this.ttsSettings)
    if (val && this.playingUtterance) {
      await this.ttsTextProvider?.syncLocation(this.playingUtterance)
    }
  }

  toggleHighlightWord = async (val?: boolean) => {
    this.ttsSettings.highlightWord = val ?? !this.ttsSettings.highlightWord
    await this.changeSettings(this.ttsSettings)
  }

  gotoCurrentLocation = async () => {
    const utterance = this.playingUtterance ?? this.texts[0]
    if (!utterance) {
      return
    }
    const { revealTtsPlaybackOwner } = await import('./ttsPlaybackOwner')
    await revealTtsPlaybackOwner()
    const status = await this.ttsTextProvider?.checkVisible(utterance)
    if (status === 'visible') {
      this.notifier.info(this.getText('reader.ttsAlreadyAtLocation', 'Already at the reading position'))
    }
    await this.ttsTextProvider?.syncLocation(utterance, true)
  }

  private resetTextAudios = async () => {
    this.voiceAbortController.abort()
    this.voiceAbortController = new AbortController()
    this.voiceConfigVersion += 1
    for (const utterance of this.texts) {
      utterance.audio = null
    }
  }

  setRate = async (val: number) => {
    this.ttsSettings.rate = val
    await this.internalChangeSettings(this.ttsSettings, this.voiceSettings, false)
    await this.ttsPlayer?.setRate(val)
  }

  setVolume = async (val: number) => {
    this.ttsSettings.volume = val
    await this.internalChangeSettings(this.ttsSettings, this.voiceSettings, false)
    await this.ttsPlayer?.setVolume(val)
  }

  private setLoading = (value: boolean) => {
    this.currentIsLoading = value
    this.events.emit(TtsEventNames.SpeechLoading, value)
  }

  private releaseStartupLoading = () => {
    if (!this.awaitingOutput) {
      return
    }
    this.awaitingOutput = false
    this.setLoading(false)
  }

  private canUpdateSpeech = () => this.currentIsVisible || this.currentIsLoading

  private isNativePlayer = () => this.ttsPlayer?.type === 'native'

  private isAudioAborted = (result: TtsAudioResult) =>
    result.code === TtsAudioErrorCode.aborted || result.description === 'Aborted'

  private notifyAudioFailure = (result: TtsAudioResult) => {
    if (this.audioFailureNotified || this.isAudioAborted(result)) {
      return
    }
    this.audioFailureNotified = true
    if (result.code === TtsAudioErrorCode.connectFailed) {
      this.notifier.error(
        this.getText(
          'reader.ttsConnectFailed',
          'Could not connect to the read-aloud service. Check your network and try again.',
        ),
      )
      return
    }
    this.notifier.error(
      this.getText('reader.ttsAudioFailed', 'Could not prepare audio. Please try again.'),
    )
  }

  play = async (options?: TtsPlayOptions) => {
    const session = ++this.playSession
    this.acceptNativeLoading = false
    this.audioFailureNotified = false
    this.awaitingOutput = true
    this.setLoading(true)
    try {
      await this.ensureInitialize()
      if (session !== this.playSession) {
        return
      }
      if (!this.ttsPlayer && this.currentPlayers.length > 0) {
        await this.changePlayer(this.currentPlayers[0])
      }
      if (options?.metadata) {
        this.setNowPlaying({
          title: options.metadata.title,
          cover: options.metadata.cover,
        })
        await this.ttsPlayer?.setMetadata?.(options.metadata)
      }

      if (options?.forcePlay || (options?.utterances && options.utterances.length > 0)) {
        await this.internalCancel(options?.reserveTexts)
      }
      if (session !== this.playSession) {
        return
      }
      if (options?.utterances && options.utterances.length > 0) {
        this.appendTexts(options.utterances)
      } else if (this.ttsTextProvider && this.texts.length === 0) {
        const texts = await this.ttsTextProvider.getTexts(undefined, {
          isStart: true,
          extractingCallback: options?.extractingCallback,
        })
        if (session !== this.playSession) {
          return
        }
        if (texts.length > 0) {
          this.appendTexts(texts)
        }
      }
      if (this.texts.length === 0) {
        this.notifier.info(this.getText('reader.ttsNoTexts', 'No text to read'))
        this.events.emit(TtsEventNames.SpeechEnd, { pendingLength: 0 })
        return
      }
      if (this.ttsPlayer?.prepareQueue) {
        await this.ttsPlayer.prepareQueue(this.texts)
      }
      if (!this.isNativePlayer()) {
        await this.preload(1)
        if (session !== this.playSession) {
          return
        }
        if (!this.texts[0]?.audio) {
          this.events.emit(TtsEventNames.SpeechEnd, { pendingLength: 0 })
          return
        }
      }
      if (options?.forcePlay || !this.speaking) {
        this.currentIsVisible = true
        await this.continuePlay()
      } else {
        await this.pause()
      }
      if (session !== this.playSession) {
        return
      }
    } finally {
      if (session === this.playSession && !this.acceptNativeLoading) {
        this.awaitingOutput = false
        this.setLoading(false)
      }
    }
  }

  private continuePlay = async () => {
    const session = this.playSession
    const previous = this.continuePlayBarrier
    let release!: () => void
    this.continuePlayBarrier = new Promise<void>((resolve) => {
      release = resolve
    })
    await previous
    try {
      if (session !== this.playSession || !this.canUpdateSpeech()) {
        return
      }
      if (!this.isNativePlayer() && !this.texts[0]?.audio) {
        await this.preload(1)
      }
      const utterance = this.texts[0]
      if (session !== this.playSession || !utterance || !this.canUpdateSpeech()) {
        return
      }
      if (!this.isNativePlayer() && !utterance.audio) {
        this.events.emit(TtsEventNames.SpeechEnd, { pendingLength: this.texts.length })
        return
      }
      await this.ttsTextProvider?.removeHighlight(utterance)
      if (session !== this.playSession || !this.canUpdateSpeech()) {
        return
      }
      if (this.isNativePlayer()) {
        this.acceptNativeLoading = true
      }
      try {
        await this.ttsPlayer?.play(utterance, this.texts.length === 1)
      } catch (error) {
        if (session === this.playSession) {
          this.acceptNativeLoading = false
        }
        throw error
      }
    } finally {
      release()
    }
  }

  private readonly maxPreLoadCount = 3

  private preload = async (count?: number) => {
    const texts = this.getTexts()
    if (texts.length === 0) {
      return
    }
    const limit = count ?? this.maxPreLoadCount
    let loadedCount = 0
    for (const currentUtterance of texts) {
      if (!currentUtterance.audio) {
        await this.ensureAudio(currentUtterance)
      }
      if (currentUtterance.audio) {
        loadedCount += 1
      }
      if (loadedCount >= limit) {
        break
      }
    }
  }

  private ensureAudio = async (utterance: Utterance): Promise<TtsAudioResult> => {
    try {
      if (utterance.audio) {
        return { success: true }
      }
      const versionAtRequest = this.voiceConfigVersion
      const text = removeCJCharWhitespace(utterance.text)
      const result = await this.ttsAudioProvider?.getAudio(text, this.audioProvider?.options?.voiceSettings, {
        signal: this.voiceAbortController.signal,
      })
      if (!result || versionAtRequest !== this.voiceConfigVersion) {
        return result ?? { success: false, description: 'Aborted' }
      }
      if (result.success) {
        utterance.audio = result.audio
        utterance.chunks = result.chunks
        return result
      }
      this.notifyAudioFailure(result)
      return result
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') {
        return { success: false, code: TtsAudioErrorCode.aborted, description: 'Aborted' }
      }
      const result: TtsAudioResult = {
        success: false,
        code: TtsAudioErrorCode.failed,
        description: e instanceof Error ? e.message : String(e),
      }
      this.notifyAudioFailure(result)
      return result
    }
  }

  private appendTexts = (utterances: Utterance[]) => {
    if (utterances.length > 0) {
      this.texts.push(...utterances)
    }
  }

  getTexts = () => this.texts

  get currentUtterance(): Utterance | undefined {
    return this.playingUtterance ?? this.texts[0]
  }

  setNowPlaying = (meta?: { title?: string; artist?: string; cover?: string | ArrayBuffer }) => {
    this.nowPlaying = {
      title: meta?.title?.trim() || this.nowPlaying.title,
      artist: meta?.artist?.trim() || this.nowPlaying.artist,
      cover: meta?.cover ?? this.nowPlaying.cover,
    }
    this.syncMediaSession()
    void this.ttsPlayer?.setMetadata?.({
      title: this.nowPlaying.title,
      cover: this.nowPlaying.cover,
    })
  }

  private syncMediaSession = () => {
    updateTtsMediaSession(
      resolveTtsPlaybackState(this.speaking, this.paused),
      this.nowPlaying,
    )
  }

  private clearTexts = async () => {
    await this.ttsTextProvider?.clearHighlights()
    this.texts.splice(0)
    this.playingUtterance = undefined
  }

  pause = async () => {
    await this.ttsPlayer?.pause()
  }

  resume = async () => {
    if (this.texts.length === 0) {
      await this.play({ forcePlay: true })
      return
    }
    await this.ttsPlayer?.resume()
  }

  clearQueueKeepingVisible = async () => {
    this.playSession += 1
    this.acceptNativeLoading = false
    this.awaitingOutput = false
    await this.internalCancel(false)
    this.currentIsVisible = true
    this.setLoading(false)
    this.syncMediaSession()
    this.events.emit(TtsEventNames.SpeechPause, this)
  }

  get loading(): boolean {
    return this.currentIsLoading
  }

  get visible(): boolean {
    return this.currentIsVisible
  }

  get speaking(): boolean {
    return this.ttsPlayer?.speaking ?? false
  }

  get paused(): boolean {
    return this.ttsPlayer?.paused ?? false
  }

  private internalCancel = async (reserveTexts?: boolean) => {
    await this.ttsPlayer?.stop()
    if (!reserveTexts) {
      await this.clearTexts()
    }
  }

  cancel = async () => {
    this.playSession += 1
    this.acceptNativeLoading = false
    this.awaitingOutput = false
    this.currentIsVisible = false
    this.setLoading(false)
    await this.internalCancel(false)
    this.events.emit(TtsEventNames.SpeechCanceled, this)
    this.syncMediaSession()
  }

  dispose = async () => {
    this.unbindMediaSession()
    await this.cancel()
    if (this.ttsPlayer) {
      this.unbindPlayerEvents(this.ttsPlayer)
    }
    await this.ttsTextProvider?.dispose()
    await this.ttsAudioProvider?.dispose()
    await this.ttsPlayer?.dispose()
    this.ttsTextProvider = undefined
    this.ttsAudioProvider = undefined
    this.ttsPlayer = undefined
    this.isInitialize = false
  }
}
