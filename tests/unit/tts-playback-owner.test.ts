import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import {
  clearTtsPlaybackOwner,
  revealTtsPlaybackOwner,
  setTtsPlaybackOwner,
} from '@/services/tts/ttsPlaybackOwner'
import { useWorkspaceStore } from '@/stores/useWorkspaceStore'

describe('ttsPlaybackOwner', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    clearTtsPlaybackOwner()
  })

  it('activates the speaking tab before location sync', async () => {
    const workspace = useWorkspaceStore()
    workspace.showWorkspace()
    const columnId = workspace.activeColumnId!
    const firstTabId = workspace.activeColumn!.activeTabId!
    const secondTabId = workspace.addTab(columnId)!
    expect(workspace.activeColumn!.activeTabId).toBe(secondTabId)

    setTtsPlaybackOwner({ columnId, tabId: firstTabId })
    await revealTtsPlaybackOwner()

    expect(workspace.activeColumnId).toBe(columnId)
    expect(workspace.activeColumn!.activeTabId).toBe(firstTabId)
  })

  it('only clears the matching playback owner', async () => {
    const workspace = useWorkspaceStore()
    workspace.showWorkspace()
    const columnId = workspace.activeColumnId!
    const firstTabId = workspace.activeColumn!.activeTabId!
    const secondTabId = workspace.addTab(columnId)!

    setTtsPlaybackOwner({ columnId, tabId: firstTabId })
    clearTtsPlaybackOwner({ columnId, tabId: secondTabId })
    await revealTtsPlaybackOwner()
    expect(workspace.activeColumn!.activeTabId).toBe(firstTabId)

    clearTtsPlaybackOwner({ columnId, tabId: firstTabId })
    workspace.setActiveTab(columnId, secondTabId)
    await revealTtsPlaybackOwner()
    expect(workspace.activeColumn!.activeTabId).toBe(secondTabId)
  })
})
