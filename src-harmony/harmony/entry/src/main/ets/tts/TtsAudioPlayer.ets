import { common, wantAgent } from '@kit.AbilityKit'
import { audio } from '@kit.AudioKit'
import { avSession } from '@kit.AVSessionKit'
import { backgroundTaskManager } from '@kit.BackgroundTasksKit'
import { deviceInfo } from '@kit.BasicServicesKit'
import { fileIo } from '@kit.CoreFileKit'
import { image } from '@kit.ImageKit'
import { media } from '@kit.MediaKit'

export interface TtsPlayerHooks {
  onState: (state: string) => void
  onTime: (positionMs: number) => void
  onSession: (action: string) => void
}

const clampRate = (rate: number): number => {
  if (!(rate > 0)) {
    return 1
  }
  if (rate < 0.125) {
    return 0.125
  }
  if (rate > 4) {
    return 4
  }
  return rate
}

const COVER_EDGE = 256

const coverSize = (width: number, height: number): image.Size => {
  const longest = width > height ? width : height
  if (!(longest > COVER_EDGE) || !(width > 0) || !(height > 0)) {
    const size: image.Size = {
      width: width > 0 ? width : 1,
      height: height > 0 ? height : 1,
    }
    return size
  }
  const scale = COVER_EDGE / longest
  const size: image.Size = {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
  return size
}

const nearestSpeed = (rate: number): media.PlaybackSpeed => {
  if (rate < 0.875) {
    return media.PlaybackSpeed.SPEED_FORWARD_0_75_X
  }
  if (rate < 1.125) {
    return media.PlaybackSpeed.SPEED_FORWARD_1_00_X
  }
  if (rate < 1.5) {
    return media.PlaybackSpeed.SPEED_FORWARD_1_25_X
  }
  if (rate < 1.875) {
    return media.PlaybackSpeed.SPEED_FORWARD_1_75_X
  }
  return media.PlaybackSpeed.SPEED_FORWARD_2_00_X
}

export class TtsAudioPlayer {
  private hooks: TtsPlayerHooks
  private context: common.UIAbilityContext | null = null
  private player: media.AVPlayer | null = null
  private session: avSession.AVSession | null = null
  private opened: fileIo.File | null = null
  private playToken = 0
  private timer = 0
  private rate = 1
  private volume = 1
  private duckedVolume = 1
  private ducked = false
  private suppressPause = false
  private currentSpeaking = false
  private currentPaused = false
  private title = 'Keepcape'
  private artist = ''
  private coverPath = ''
  private cover: image.PixelMap | null = null
  private submittedCover: image.PixelMap | null = null
  private metadataDirty = false
  private backgroundRunning = false
  private stopWait: (() => void) | null = null
  private reportedFailure = 0

  constructor(hooks: TtsPlayerHooks) {
    this.hooks = hooks
  }

  bindContext = (context: common.UIAbilityContext): void => {
    this.context = context
  }

  get speaking(): boolean {
    return this.currentSpeaking
  }

  get paused(): boolean {
    return this.currentPaused
  }

  setRate = async (rate: number): Promise<void> => {
    this.rate = clampRate(rate)
    await this.applyRate()
    await this.publishPlayback(this.currentSpeaking)
  }

  setVolume = async (volume: number): Promise<void> => {
    const next = volume >= 0 ? volume : 1
    this.volume = next > 1 ? 1 : next
    await this.applyVolume()
  }

  setMetadata = async (title: string, coverPath: string, artist: string): Promise<void> => {
    if (title.length > 0 && title !== this.title) {
      this.title = title
      this.metadataDirty = true
    }
    if (artist !== this.artist) {
      this.artist = artist
      this.metadataDirty = true
    }
    if (coverPath !== this.coverPath) {
      this.coverPath = coverPath
      await this.loadCover(coverPath)
      this.metadataDirty = true
    }
    await this.publishMetadata()
  }

  setArtist = async (artist: string): Promise<void> => {
    if (artist === this.artist) {
      return
    }
    this.artist = artist
    this.metadataDirty = true
    await this.publishMetadata()
  }

  playFile = async (path: string): Promise<void> => {
    const token = ++this.playToken
    const player = await this.ensurePlayer()
    if (token !== this.playToken || player == null) {
      return
    }
    this.stopClock()
    if (player.state !== 'idle') {
      try {
        await player.reset()
      } catch (_error) {
      }
    }
    if (token !== this.playToken) {
      return
    }
    this.closeFd()
    const opened = fileIo.openSync(path, fileIo.OpenMode.READ_ONLY)
    const stat = fileIo.statSync(path)
    this.opened = opened
    const descriptor: media.AVFileDescriptor = { fd: opened.fd, offset: 0, length: stat.size }
    player.fdSrc = descriptor
  }

  pause = async (): Promise<void> => {
    const player = this.player
    if (player == null) {
      this.hooks.onState('pause')
      return
    }
    try {
      await player.pause()
    } catch (_error) {
    }
  }

  resume = async (): Promise<void> => {
    const player = this.player
    if (player == null) {
      this.hooks.onState('start')
      return
    }
    try {
      await player.play()
    } catch (_error) {
    }
  }

  stopAndWait = async (): Promise<void> => {
    this.playToken += 1
    this.suppressPause = true
    this.stopClock()
    this.currentSpeaking = false
    this.currentPaused = false
    const player = this.player
    if (player == null) {
      this.suppressPause = false
      await this.stopBackground()
      return
    }
    const state = player.state
    if (state === 'playing' || state === 'paused' || state === 'prepared' || state === 'completed') {
      await new Promise<void>((resolve: () => void) => {
        this.stopWait = resolve
        player.stop().catch(() => {
          if (this.stopWait) {
            this.stopWait()
            this.stopWait = null
          }
        })
        setTimeout(() => {
          if (this.stopWait) {
            this.stopWait()
            this.stopWait = null
          }
        }, 800)
      })
    }
    this.suppressPause = false
    await this.stopBackground()
    await this.publishPlayback(false)
  }

  release = async (): Promise<void> => {
    await this.stopAndWait()
    this.closeFd()
    await this.releaseCover()
    if (this.session) {
      try {
        await this.session.deactivate()
        await this.session.destroy()
      } catch (_error) {
      }
      this.session = null
    }
    if (this.player) {
      try {
        await this.player.release()
      } catch (_error) {
      }
      this.player = null
    }
  }

  private ensurePlayer = async (): Promise<media.AVPlayer | null> => {
    if (this.player) {
      return this.player
    }
    const player = await media.createAVPlayer()
    this.player = player
    player.on('stateChange', (state: string) => {
      void this.onState(state)
    })
    player.on('error', () => {
      this.reportFailure()
    })
    player.on('audioInterrupt', (info: audio.InterruptEvent) => {
      void this.onInterrupt(info)
    })
    await this.ensureSession()
    return player
  }

  private onState = async (state: string): Promise<void> => {
    if (state === 'initialized') {
      const player = this.player
      if (player == null) {
        return
      }
      const renderer: audio.AudioRendererInfo = {
        usage: audio.StreamUsage.STREAM_USAGE_MUSIC,
        rendererFlags: 0,
      }
      player.audioRendererInfo = renderer
      try {
        await player.prepare()
      } catch (_error) {
        this.reportFailure()
      }
      return
    }
    if (state === 'prepared') {
      await this.applyRate()
      await this.applyVolume()
      try {
        await this.player?.play()
      } catch (_error) {
        this.reportFailure()
      }
      return
    }
    if (state === 'playing') {
      this.currentSpeaking = true
      this.currentPaused = false
      this.startClock()
      await this.startBackground()
      await this.publishMetadata()
      await this.publishPlayback(true)
      this.hooks.onState('start')
      return
    }
    if (state === 'paused') {
      this.stopClock()
      if (this.suppressPause) {
        return
      }
      this.currentSpeaking = false
      this.currentPaused = true
      await this.publishPlayback(false)
      this.hooks.onState('pause')
      return
    }
    if (state === 'completed') {
      this.stopClock()
      this.currentSpeaking = false
      this.currentPaused = false
      await this.publishPlayback(false)
      this.hooks.onState('end')
      return
    }
    if (state === 'stopped' || state === 'idle') {
      if (this.stopWait) {
        this.stopWait()
        this.stopWait = null
      }
    }
  }

  private onInterrupt = async (info: audio.InterruptEvent): Promise<void> => {
    const hint = info.hintType
    if (hint === audio.InterruptHint.INTERRUPT_HINT_PAUSE || hint === audio.InterruptHint.INTERRUPT_HINT_STOP) {
      await this.pause()
      return
    }
    if (hint === audio.InterruptHint.INTERRUPT_HINT_RESUME) {
      if (this.currentPaused) {
        await this.resume()
      }
      return
    }
    if (hint === audio.InterruptHint.INTERRUPT_HINT_DUCK) {
      this.ducked = true
      this.duckedVolume = this.volume
      await this.applyVolume(0.2)
      return
    }
    if (hint === audio.InterruptHint.INTERRUPT_HINT_UNDUCK) {
      this.ducked = false
      await this.applyVolume(this.duckedVolume)
    }
  }

  private applyRate = async (): Promise<void> => {
    const player = this.player
    if (player == null || (player.state !== 'prepared' && player.state !== 'playing' && player.state !== 'paused')) {
      return
    }
    try {
      await player.setPlaybackRate(this.rate)
    } catch (_error) {
      try {
        player.setSpeed(nearestSpeed(this.rate))
      } catch (_speedError) {
      }
    }
  }

  private applyVolume = async (override?: number): Promise<void> => {
    const player = this.player
    if (player == null) {
      return
    }
    const value = override === undefined ? (this.ducked ? Math.min(this.volume, 0.2) : this.volume) : override
    try {
      await player.setVolume(value)
    } catch (_error) {
    }
  }

  private startClock = (): void => {
    this.stopClock()
    this.timer = setInterval(() => {
      const player = this.player
      if (player == null || player.state !== 'playing') {
        return
      }
      this.hooks.onTime(player.currentTime)
      void this.publishPlayback(true)
    }, 300)
  }

  private stopClock = (): void => {
    if (this.timer !== 0) {
      clearInterval(this.timer)
      this.timer = 0
    }
  }

  private ensureSession = async (): Promise<void> => {
    const context = this.context
    if (this.session || context == null) {
      return
    }
    try {
      const session = await avSession.createAVSession(context, 'keepcape-tts', 'audio')
      session.on('play', () => {
        this.hooks.onSession('resume')
      })
      session.on('pause', () => {
        this.hooks.onSession('pause')
      })
      session.on('stop', () => {
        this.hooks.onSession('pause')
      })
      session.on('playNext', () => {
        this.hooks.onSession('next')
      })
      session.on('playPrevious', () => {
        this.hooks.onSession('previous')
      })
      await session.activate()
      this.session = session
      await this.publishMetadata()
    } catch (_error) {
    }
  }

  private publishMetadata = async (): Promise<void> => {
    if (!this.metadataDirty) {
      return
    }
    const session = this.session
    if (session == null) {
      return
    }
    let snapshot: image.PixelMap | null = null
    if (this.cover) {
      try {
        snapshot = await this.cover.clone()
      } catch (_error) {
        return
      }
    }
    try {
      if (snapshot) {
        const metadata: avSession.AVMetadata = {
          assetId: 'keepcape-tts',
          title: this.title,
          artist: this.artist,
          mediaImage: snapshot,
          avQueueImage: snapshot,
        }
        await session.setAVMetadata(metadata)
      } else {
        const metadata: avSession.AVMetadata = {
          assetId: 'keepcape-tts',
          title: this.title,
          artist: this.artist,
        }
        await session.setAVMetadata(metadata)
      }
      const previous = this.submittedCover
      this.submittedCover = snapshot
      this.metadataDirty = false
      if (previous) {
        await previous.release()
      }
    } catch (_error) {
      if (snapshot) {
        await snapshot.release()
      }
    }
  }

  private publishPlayback = async (playing: boolean): Promise<void> => {
    const session = this.session
    if (session == null) {
      return
    }
    const position = this.player?.currentTime ?? 0
    try {
      await session.setAVPlaybackState({
        state: playing
          ? avSession.PlaybackState.PLAYBACK_STATE_PLAY
          : this.currentPaused
            ? avSession.PlaybackState.PLAYBACK_STATE_PAUSE
            : avSession.PlaybackState.PLAYBACK_STATE_STOP,
        position: { elapsedTime: position, updateTime: Date.now() },
        speed: this.rate,
      })
    } catch (_error) {
    }
  }

  private loadCover = async (path: string): Promise<void> => {
    if (this.cover) {
      await this.cover.release()
      this.cover = null
    }
    if (path.length === 0) {
      return
    }
    let opened: fileIo.File | null = null
    let source: image.ImageSource | null = null
    try {
      opened = fileIo.openSync(path, fileIo.OpenMode.READ_ONLY)
      source = image.createImageSource(opened.fd)
      const info = source.getImageInfoSync()
      const options: image.DecodingOptions = {
        desiredSize: coverSize(info.size.width, info.size.height),
        desiredPixelFormat: image.PixelMapFormat.RGBA_8888,
      }
      this.cover = await source.createPixelMap(options)
    } catch (_error) {
      if (this.cover) {
        await this.cover.release()
        this.cover = null
      }
    } finally {
      if (source) {
        await source.release()
      }
      if (opened) {
        try {
          fileIo.closeSync(opened)
        } catch (_closeError) {
        }
      }
    }
  }

  private releaseCover = async (): Promise<void> => {
    if (this.cover) {
      await this.cover.release()
      this.cover = null
    }
    if (this.submittedCover) {
      await this.submittedCover.release()
      this.submittedCover = null
    }
  }

  private startBackground = async (): Promise<void> => {
    const context = this.context
    if (this.backgroundRunning || context == null || deviceInfo.deviceType === '2in1') {
      return
    }
    try {
      const agent = await wantAgent.getWantAgent({
        wants: [{
          bundleName: context.abilityInfo.bundleName,
          abilityName: 'EntryAbility',
        }],
        actionType: wantAgent.OperationType.START_ABILITY,
        requestCode: 0,
        wantAgentFlags: [wantAgent.WantAgentFlags.UPDATE_PRESENT_FLAG],
      })
      await backgroundTaskManager.startBackgroundRunning(
        context,
        backgroundTaskManager.BackgroundMode.AUDIO_PLAYBACK,
        agent,
      )
      this.backgroundRunning = true
    } catch (_error) {
      this.backgroundRunning = false
    }
  }

  private stopBackground = async (): Promise<void> => {
    const context = this.context
    if (!this.backgroundRunning || context == null) {
      return
    }
    try {
      await backgroundTaskManager.stopBackgroundRunning(context)
    } catch (_error) {
      }
    this.backgroundRunning = false
  }

  private reportFailure = (): void => {
    if (this.reportedFailure === this.playToken) {
      return
    }
    this.reportedFailure = this.playToken
    this.stopClock()
    this.currentSpeaking = false
    this.currentPaused = false
    this.hooks.onState('end')
  }

  private closeFd = (): void => {
    const opened = this.opened
    this.opened = null
    if (opened == null) {
      return
    }
    try {
      fileIo.closeSync(opened)
    } catch (_error) {
    }
  }
}
