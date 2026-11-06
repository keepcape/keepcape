export type TtsNowPlaying = {
  title?: string
  artist?: string
  album?: string
  cover?: string | ArrayBuffer
}

let ownedArtworkUrl: string | undefined
let ownedCover: string | ArrayBuffer | undefined
let publishedArtworkSrc: string | undefined
let publishedTitle = ''
let publishedArtist = ''
let publishedAlbum = ''

const revokeOwnedArtwork = () => {
  if (ownedArtworkUrl) {
    URL.revokeObjectURL(ownedArtworkUrl)
    ownedArtworkUrl = undefined
  }
  ownedCover = undefined
}

const resolveArtworkSrc = (cover?: string | ArrayBuffer) => {
  if (!cover) {
    revokeOwnedArtwork()
    return undefined
  }
  if (cover === ownedCover) {
    if (typeof cover === 'string') {
      return cover
    }
    if (ownedArtworkUrl) {
      return ownedArtworkUrl
    }
  }
  revokeOwnedArtwork()
  ownedCover = cover
  if (typeof cover === 'string') {
    return cover
  }
  ownedArtworkUrl = URL.createObjectURL(new Blob([cover], { type: 'image/jpeg' }))
  return ownedArtworkUrl
}

export type TtsMediaSessionHandlers = {
  play: () => void | Promise<void>
  pause: () => void | Promise<void>
  stop: () => void | Promise<void>
}

const mediaSessionOf = () => {
  if (typeof navigator === 'undefined') {
    return undefined
  }
  return navigator.mediaSession
}

export const bindTtsMediaSession = (handlers: TtsMediaSessionHandlers): (() => void) => {
  const session = mediaSessionOf()
  if (!session) {
    return () => {}
  }
  session.setActionHandler('play', () => {
    void handlers.play()
  })
  session.setActionHandler('pause', () => {
    void handlers.pause()
  })
  session.setActionHandler('stop', () => {
    void handlers.stop()
  })
  return () => {
    session.setActionHandler('play', null)
    session.setActionHandler('pause', null)
    session.setActionHandler('stop', null)
    session.playbackState = 'none'
    session.metadata = null
    publishedArtworkSrc = undefined
    publishedTitle = ''
    publishedArtist = ''
    publishedAlbum = ''
  }
}

export const updateTtsMediaSession = (
  state: MediaSessionPlaybackState,
  meta?: TtsNowPlaying,
): void => {
  const session = mediaSessionOf()
  if (!session) {
    return
  }
  session.playbackState = state
  if (meta?.title || meta?.cover) {
    const artworkSrc = resolveArtworkSrc(meta.cover)
    const title = meta.title ?? ''
    const artist = meta.artist ?? ''
    const album = meta.album ?? ''
    if (
      session.metadata
      && artworkSrc === publishedArtworkSrc
      && title === publishedTitle
      && artist === publishedArtist
      && album === publishedAlbum
    ) {
      return
    }
    publishedArtworkSrc = artworkSrc
    publishedTitle = title
    publishedArtist = artist
    publishedAlbum = album
    session.metadata = new MediaMetadata({
      title,
      artist,
      album,
      artwork: artworkSrc ? [{ src: artworkSrc, sizes: '512x512' }] : [],
    })
  }
}

export const resolveTtsPlaybackState = (
  speaking: boolean,
  paused: boolean,
): MediaSessionPlaybackState => {
  if (paused) {
    return 'paused'
  }
  if (speaking) {
    return 'playing'
  }
  return 'none'
}
