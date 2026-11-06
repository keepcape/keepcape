import { useWorkspaceStore } from '@/stores/useWorkspaceStore'

type TtsPlaybackOwner = {
  columnId: string
  tabId: string
}

let playbackOwner: TtsPlaybackOwner | null = null

export const setTtsPlaybackOwner = (owner: TtsPlaybackOwner | null) => {
  playbackOwner = owner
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
  if (!playbackOwner) {
    return
  }
  const workspace = useWorkspaceStore()
  const { columnId, tabId } = playbackOwner
  const column = workspace.columns.find((item) => item.id === columnId)
  if (!column?.tabIds.includes(tabId)) {
    return
  }
  if (workspace.activeColumnId === columnId && column.activeTabId === tabId) {
    return
  }
  workspace.setActiveTab(columnId, tabId)
  workspace.showWorkspace()
  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => resolve())
    })
  })
}
