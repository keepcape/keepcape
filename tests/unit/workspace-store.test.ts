import { ReaderHub } from '@foxycape/core/ReaderHub'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pageExitHoldMs } from '@/motion/pageTransition'
import { bindTabReader } from '@/reader/tabReader'
import { useWorkspaceStore } from '@/stores'
import { setCurrentUser, type User } from '../testUserSession'

const useExitTimers = () => {
  vi.useFakeTimers()
}

const settleExit = () => vi.advanceTimersByTimeAsync(pageExitHoldMs())

describe('useWorkspaceStore', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  afterEach(async () => {
    vi.useRealTimers()
    const leftover = [...ReaderHub.readers]
    for (const reader of leftover) {
      await ReaderHub.disposeReader(reader)
    }
  })

  it('starts on the home view', () => {
    const workspace = useWorkspaceStore()
    expect(workspace.view).toBe('home')
    expect(workspace.hasOpenedWorkspace).toBe(false)
  })

  it('keeps workspace mounted state after returning to the home shell', () => {
    const workspace = useWorkspaceStore()
    workspace.showWorkspace()
    expect(workspace.view).toBe('workspace')
    expect(workspace.hasOpenedWorkspace).toBe(true)
    workspace.showHome()
    expect(workspace.view).toBe('home')
    expect(workspace.hasOpenedWorkspace).toBe(true)
  })

  it('returns home when showBookshelf is called', () => {
    const workspace = useWorkspaceStore()
    workspace.showWorkspace()
    workspace.showBookshelf()
    expect(workspace.view).toBe('home')
    expect(workspace.isShelfFromWorkspace).toBe(true)
  })

  it('does not treat a plain home visit as a shelf picker', () => {
    const workspace = useWorkspaceStore()
    workspace.showWorkspace()
    expect(workspace.isShelfFromWorkspace).toBe(false)
    workspace.showHome()
    expect(workspace.view).toBe('home')
    expect(workspace.hasOpenedWorkspace).toBe(true)
    expect(workspace.isShelfFromWorkspace).toBe(false)
  })

  it('clears the shelf picker flag when returning to workspace', () => {
    const workspace = useWorkspaceStore()
    workspace.showWorkspace()
    workspace.showBookshelf()
    expect(workspace.isShelfFromWorkspace).toBe(true)
    workspace.showWorkspace()
    expect(workspace.view).toBe('workspace')
    expect(workspace.hasOpenedWorkspace).toBe(true)
    expect(workspace.isShelfFromWorkspace).toBe(false)
  })

  it('exits the workspace session and resets tabs', async () => {
    useExitTimers()
    const workspace = useWorkspaceStore()
    workspace.showWorkspace()
    const previousTabId = workspace.columns[0]!.tabIds[0]!
    workspace.addTab(workspace.columns[0]!.id, { title: 'second' })
    const pending = workspace.exitWorkspace()

    expect(workspace.view).toBe('home')
    expect(workspace.hasOpenedWorkspace).toBe(false)
    expect(workspace.isExitSettling).toBe(true)
    expect(workspace.tabs[previousTabId]).toBeDefined()

    await settleExit()
    await pending
    expect(workspace.columns).toHaveLength(1)
    expect(workspace.columns[0]?.tabIds).toHaveLength(1)
    expect(workspace.columns[0]?.tabIds[0]).not.toBe(previousTabId)
    expect(workspace.tabs[previousTabId]).toBeUndefined()
    expect(workspace.isShelfFromWorkspace).toBe(false)
    expect(workspace.isExitSettling).toBe(false)
    vi.useRealTimers()
  })

  it('disposes leftover readers when exiting workspace', async () => {
    useExitTimers()
    const leftover = {
      id: 'leftover-reader',
      dispose: vi.fn(async () => undefined),
      events: { on: vi.fn(), off: vi.fn() },
    }
    ReaderHub.addReader(leftover as never)
    const workspace = useWorkspaceStore()
    workspace.showWorkspace()
    const pending = workspace.exitWorkspace()
    expect(leftover.dispose).not.toHaveBeenCalled()

    await settleExit()
    await pending

    expect(leftover.dispose).toHaveBeenCalledTimes(1)
    expect(ReaderHub.readers).toHaveLength(0)
    vi.useRealTimers()
  })

  it('shows the home shelf before leftover readers finish disposing', async () => {
    useExitTimers()
    let releaseDispose: () => void = () => {}
    const dispose = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          releaseDispose = resolve
        }),
    )
    const leftover = {
      id: 'slow-reader',
      dispose,
      events: { on: vi.fn(), off: vi.fn() },
    }
    ReaderHub.addReader(leftover as never)
    const workspace = useWorkspaceStore()
    workspace.showWorkspace()

    const pending = workspace.exitWorkspace()

    expect(dispose).not.toHaveBeenCalled()
    expect(workspace.view).toBe('home')
    expect(workspace.hasOpenedWorkspace).toBe(false)
    expect(ReaderHub.readers).toHaveLength(1)

    await settleExit()
    expect(dispose).toHaveBeenCalledTimes(1)
    expect(ReaderHub.readers).toHaveLength(0)

    releaseDispose()
    await pending
    vi.useRealTimers()
  })

  it('cancels a pending exit when the workspace opens again', async () => {
    useExitTimers()
    const leftover = {
      id: 'kept-reader',
      dispose: vi.fn(async () => undefined),
      events: { on: vi.fn(), off: vi.fn() },
    }
    ReaderHub.addReader(leftover as never)
    const workspace = useWorkspaceStore()
    workspace.showWorkspace()
    const previousTabId = workspace.columns[0]!.tabIds[0]!
    const pending = workspace.exitWorkspace()
    workspace.showWorkspace()

    await settleExit()
    await pending

    expect(leftover.dispose).not.toHaveBeenCalled()
    expect(workspace.view).toBe('workspace')
    expect(workspace.hasOpenedWorkspace).toBe(true)
    expect(workspace.isExitSettling).toBe(false)
    expect(workspace.tabs[previousTabId]).toBeDefined()
    vi.useRealTimers()
  })

  it('starts with one equal column and one resource tab', () => {
    const workspace = useWorkspaceStore()

    expect(workspace.columns).toHaveLength(1)
    expect(workspace.columns[0]?.tabIds).toHaveLength(1)
    expect(workspace.columns[0]?.widthRatio).toBe(1)
    expect(workspace.activeColumnId).toBe(workspace.columns[0]?.id)

    const tabId = workspace.columns[0]?.tabIds[0]
    expect(tabId).toBeTruthy()
    expect(workspace.tabs[tabId!]?.type).toBe('resource')
  })

  it('adds an equal column and activates it', () => {
    const workspace = useWorkspaceStore()
    const firstId = workspace.columns[0]?.id
    const secondId = workspace.addColumn()

    expect(workspace.columns).toHaveLength(2)
    expect(workspace.activeColumnId).toBe(secondId)
    expect(workspace.columns[0]?.id).toBe(firstId)
    expect(workspace.columns[0]?.widthRatio).toBeCloseTo(0.5)
    expect(workspace.columns[1]?.widthRatio).toBeCloseTo(0.5)
    expect(workspace.columns[1]?.tabIds).toHaveLength(1)
  })

  it('inserts a new column immediately after the specified column', () => {
    const workspace = useWorkspaceStore()
    const firstId = workspace.columns[0]!.id
    const thirdId = workspace.addColumn(firstId)
    const secondId = workspace.addColumn(firstId)

    expect(workspace.columns.map((column) => column.id)).toEqual([firstId, secondId, thirdId])
    expect(workspace.activeColumnId).toBe(secondId)
    expect(workspace.columns[0]?.widthRatio).toBeCloseTo(1 / 3)
    expect(workspace.columns[1]?.widthRatio).toBeCloseTo(1 / 3)
    expect(workspace.columns[2]?.widthRatio).toBeCloseTo(1 / 3)
  })

  it('dedupes the same bookshelfId within a column', () => {
    const workspace = useWorkspaceStore()
    const columnId = workspace.columns[0]!.id
    const firstTabId = workspace.addTab(columnId, {
      url: { name: 'a.epub' },
      payload: { bookshelfId: 7 },
      title: 'a',
    })
    const again = workspace.addTab(columnId, {
      url: { name: 'b.epub' },
      payload: { bookshelfId: 7 },
      title: 'b',
    })
    expect(again).toBe(firstTabId)
    expect(workspace.columns[0]?.tabIds).toHaveLength(2)
  })

  it('dedupes the same url within a column and allows it across columns', () => {
    const workspace = useWorkspaceStore()
    const firstColumnId = workspace.columns[0]!.id
    const url = '/static/sample.epub'

    const firstTabId = workspace.addTab(firstColumnId, { url, title: 'sample' })
    const again = workspace.addTab(firstColumnId, { url, title: 'sample again' })
    expect(again).toBe(firstTabId)
    expect(workspace.columns[0]?.tabIds).toHaveLength(2)

    const secondColumnId = workspace.addColumn()
    const otherTabId = workspace.addTab(secondColumnId, { url, title: 'sample' })
    expect(otherTabId).not.toBe(firstTabId)
    expect(workspace.getColumn(secondColumnId)?.activeTabId).toBe(otherTabId)
  })

  it('removes a tab before its reader finishes disposing', () => {
    let releaseDispose: (() => void) | undefined
    const reader = {
      id: 'closing-reader',
      disposed: false,
      dispose: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            releaseDispose = () => {
              reader.disposed = true
              resolve()
            }
          }),
      ),
      events: { on: vi.fn(), off: vi.fn() },
    }
    ReaderHub.addReader(reader as never)
    const workspace = useWorkspaceStore()
    const columnId = workspace.columns[0]!.id
    const firstTabId = workspace.columns[0]!.tabIds[0]!
    const secondTabId = workspace.addTab(columnId, { title: 'second' })!
    bindTabReader(secondTabId, reader as never)

    workspace.closeTab(columnId, secondTabId)

    expect(reader.dispose).toHaveBeenCalledTimes(1)
    expect(reader.disposed).toBe(false)
    expect(workspace.tabs[secondTabId]).toBeUndefined()
    expect(workspace.columns[0]?.tabIds).toEqual([firstTabId])
    expect(workspace.columns[0]?.activeTabId).toBe(firstTabId)

    releaseDispose?.()
    expect(reader.disposed).toBe(true)
  })

  it('closes a tab and activates a neighbor', () => {
    const workspace = useWorkspaceStore()
    const columnId = workspace.columns[0]!.id
    const firstTabId = workspace.columns[0]!.tabIds[0]!
    const secondTabId = workspace.addTab(columnId, { title: 'second' })!

    expect(workspace.columns[0]?.activeTabId).toBe(secondTabId)
    workspace.closeTab(columnId, secondTabId)
    expect(workspace.columns[0]?.tabIds).toEqual([firstTabId])
    expect(workspace.columns[0]?.activeTabId).toBe(firstTabId)
    expect(workspace.tabs[secondTabId]).toBeUndefined()
  })

  it('returns to the bookshelf when the last column is closed', async () => {
    useExitTimers()
    const workspace = useWorkspaceStore()
    workspace.showWorkspace()
    const previousTabId = workspace.columns[0]!.tabIds[0]!
    workspace.removeColumn(workspace.columns[0]!.id)

    expect(workspace.view).toBe('home')
    expect(workspace.hasOpenedWorkspace).toBe(false)
    expect(workspace.tabs[previousTabId]).toBeDefined()

    await settleExit()
    expect(workspace.columns).toHaveLength(1)
    expect(workspace.columns[0]?.tabIds).toHaveLength(1)
    expect(workspace.columns[0]?.tabIds[0]).not.toBe(previousTabId)
    expect(workspace.tabs[previousTabId]).toBeUndefined()
    vi.useRealTimers()
  })

  it('returns to the bookshelf when the last tab of the last column is closed', async () => {
    useExitTimers()
    const workspace = useWorkspaceStore()
    workspace.showWorkspace()
    const columnId = workspace.columns[0]!.id
    const tabId = workspace.columns[0]!.tabIds[0]!
    workspace.closeTab(columnId, tabId)

    expect(workspace.view).toBe('home')
    expect(workspace.hasOpenedWorkspace).toBe(false)
    expect(workspace.tabs[tabId]).toBeDefined()

    await settleExit()
    expect(workspace.columns).toHaveLength(1)
    expect(workspace.columns[0]?.tabIds).toHaveLength(1)
    expect(workspace.tabs[tabId]).toBeUndefined()
    vi.useRealTimers()
  })

  it('stays in workspace when a column remains after close', () => {
    const workspace = useWorkspaceStore()
    workspace.showWorkspace()
    const firstId = workspace.columns[0]!.id
    const secondId = workspace.addColumn()
    workspace.removeColumn(secondId)

    expect(workspace.view).toBe('workspace')
    expect(workspace.columns.map((column) => column.id)).toEqual([firstId])
  })

  it('treats the first column as the leading window-edge column', () => {
    const workspace = useWorkspaceStore()
    const firstId = workspace.columns[0]!.id
    const secondId = workspace.addColumn()

    expect(workspace.isLeadingColumn(firstId)).toBe(true)
    expect(workspace.isLeadingColumn(secondId)).toBe(false)
    expect(workspace.isLeadingColumn()).toBe(false)
  })

  it('toggles the column sidebar off by default', () => {
    const workspace = useWorkspaceStore()
    const columnId = workspace.columns[0]!.id

    expect(workspace.isSidebarOpen(columnId)).toBe(false)
    workspace.toggleSidebar(columnId)
    expect(workspace.isSidebarOpen(columnId)).toBe(true)
    workspace.toggleSidebar(columnId)
    expect(workspace.isSidebarOpen(columnId)).toBe(false)
    workspace.toggleSidebar(columnId)
    workspace.closeSidebar(columnId)
    expect(workspace.isSidebarOpen(columnId)).toBe(false)
    workspace.closeSidebar(columnId)
    expect(workspace.isSidebarOpen(columnId)).toBe(false)
  })

  it('closes a section and all of its tabs', () => {
    const workspace = useWorkspaceStore()
    const firstId = workspace.columns[0]!.id
    workspace.addTab(firstId, { title: 'second' })
    const secondId = workspace.addColumn()
    const closedTabIds = [...workspace.getColumn(firstId)!.tabIds]

    workspace.closeSection(firstId)

    expect(workspace.columns.map((column) => column.id)).toEqual([secondId])
    expect(workspace.activeColumnId).toBe(secondId)
    for (const tabId of closedTabIds) {
      expect(workspace.tabs[tabId]).toBeUndefined()
    }
  })

  it('moves active column to a remaining column after close', () => {
    const workspace = useWorkspaceStore()
    const firstId = workspace.columns[0]!.id
    const secondId = workspace.addColumn()
    expect(workspace.activeColumnId).toBe(secondId)

    workspace.removeColumn(secondId)
    expect(workspace.columns.map((column) => column.id)).toEqual([firstId])
    expect(workspace.activeColumnId).toBe(firstId)
  })

  it('opens an independent AI panel that is not bound to a column', () => {
    const workspace = useWorkspaceStore()
    expect(workspace.showAi).toBe(false)
    expect(workspace.aiDraft).toBeNull()

    workspace.openAi({
      citation: { id: '1', resourceId: 'doc-1', resourceTitle: '', snippet: 'selected quote' },
    })
    expect(workspace.showAi).toBe(true)
    expect(workspace.aiDraft?.text).toBeUndefined()
    expect(workspace.aiDraft?.citation?.snippet).toBe('selected quote')
    expect(workspace.aiDraftRevision).toBe(1)

    workspace.openAi({
      citation: { id: '1', resourceId: 'doc-2', resourceTitle: '', snippet: 'another quote' },
    })
    expect(workspace.aiDraft?.text).toBeUndefined()
    expect(workspace.aiDraft?.citation?.snippet).toBe('another quote')
    expect(workspace.aiDraftRevision).toBe(2)

    workspace.closeAi()
    expect(workspace.showAi).toBe(false)
    expect(workspace.aiDraft?.citation?.snippet).toBe('another quote')

    workspace.toggleAi()
    expect(workspace.showAi).toBe(true)
    workspace.toggleAi()
    expect(workspace.showAi).toBe(false)
  })

  it('keeps a citation return until it is resumed or discarded', () => {
    const workspace = useWorkspaceStore()
    workspace.openAi()
    expect(workspace.aiCitationReturn).toBe(false)
    expect(workspace.aiSheetDiscardNonce).toBe(0)

    workspace.beginAiCitationReturn()
    expect(workspace.showAi).toBe(false)
    expect(workspace.aiCitationReturn).toBe(true)
    expect(workspace.aiSheetDiscardNonce).toBe(0)

    workspace.openAi()
    expect(workspace.showAi).toBe(true)
    expect(workspace.aiCitationReturn).toBe(true)
    workspace.clearAiCitationReturn()
    expect(workspace.aiCitationReturn).toBe(false)
    expect(workspace.showAi).toBe(true)

    workspace.beginAiCitationReturn()
    workspace.discardAiCitationReturn()
    expect(workspace.showAi).toBe(false)
    expect(workspace.aiCitationReturn).toBe(false)
    expect(workspace.aiSheetDiscardNonce).toBe(1)
  })

  it('toggles AI model settings independently of the panel', () => {
    const workspace = useWorkspaceStore()
    expect(workspace.showAiModelSettings).toBe(false)
    workspace.openAiModelSettings({ x: 120, y: 80 })
    expect(workspace.showAiModelSettings).toBe(true)
    expect(workspace.aiOverlayOrigin).toEqual({ x: 120, y: 80 })
    workspace.closeAiModelSettings()
    expect(workspace.showAiModelSettings).toBe(false)
  })

  it('toggles AI language settings independently of the panel', () => {
    const workspace = useWorkspaceStore()
    expect(workspace.showAiLanguageSettings).toBe(false)
    workspace.openAiLanguageSettings()
    expect(workspace.showAiLanguageSettings).toBe(true)
    workspace.closeAiLanguageSettings()
    expect(workspace.showAiLanguageSettings).toBe(false)
  })

  it('toggles AI access choice independently of the panel', () => {
    const workspace = useWorkspaceStore()
    expect(workspace.showAiAccessChoice).toBe(false)
    workspace.openAiAccessChoice({ x: 24, y: 16 })
    expect(workspace.showAiAccessChoice).toBe(true)
    expect(workspace.showLogin).toBe(false)
    expect(workspace.aiAccessChoiceMode).toBe('need-login')
    expect(workspace.aiOverlayOrigin).toEqual({ x: 24, y: 16 })
    workspace.closeAiAccessChoice()
    expect(workspace.showAiAccessChoice).toBe(false)
  })

  it('opens AI access choice in quota mode', () => {
    setCurrentUser({
      accessToken: 'token',
      refreshToken: 'refresh',
      accessTokenExpirationTime: new Date(Date.now() + 60_000),
      refreshTokenExpirationTime: new Date(Date.now() + 60_000),
    } as User)
    const workspace = useWorkspaceStore()
    workspace.openAiAccessChoice({ mode: 'quota' }, () => true)
    expect(workspace.showAiAccessChoice).toBe(true)
    expect(workspace.aiAccessChoiceMode).toBe('quota')
    workspace.closeAiAccessChoice()
    expect(workspace.aiAccessChoiceMode).toBe('need-login')
  })

  it('toggles login independently of the panel', () => {
    const workspace = useWorkspaceStore()
    expect(workspace.showLogin).toBe(false)
    workspace.openLogin({ x: 40, y: 20 })
    expect(workspace.showLogin).toBe(true)
    expect(workspace.aiOverlayOrigin).toEqual({ x: 40, y: 20 })
    workspace.closeLogin()
    expect(workspace.showLogin).toBe(false)
  })
})
