type TtsPlaybackOwner = {
  columnId: string
  tabId: string
}

type TtsRevealHandler = (owner: TtsPlaybackOwner) => Promise<void> | void

let playbackOwner: TtsPlaybackOwner | null = null
let revealHandler: TtsRevealHandler | null = null

export const setTtsPlaybackOwner = (owner: TtsPlaybackOwner | null) => {
  playbackOwner = owner
}

export const setTtsRevealHandler = (handler: TtsRevealHandler | null) => {
  revealHandler = handler
}

export const clearTtsPlaybackOwner = (owner?: TtsPlaybackOwner | null) => {
  if (!owner || !playbackOwner) {
    if (!owner) {
      playbackOwner = null
    }
    return
  }
  if (playbackOwner.columnId === owner.columnId && playbackOwner.tabId === owner.tabId) {
    playbackOwner = null
  }
}

/** Bring the speaking book tab to the front before syncing location. */
export const revealTtsPlaybackOwner = async () => {
  if (!playbackOwner || !revealHandler) {
    return
  }
  await revealHandler(playbackOwner)
}
