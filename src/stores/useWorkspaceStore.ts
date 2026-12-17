import { getUuid } from '@foxycape/core/kernal/common/uuid'
import { ReaderHub } from '@foxycape/core/ReaderHub'
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type { AiDraft } from '@/ai/chat/types'
import { pageExitHoldMs } from '@/motion/pageTransition'
import { getTabUrlKey, type OpenTabInput, type TabContent, type WorkspaceColumn } from '@/tabs/types'
import { disposeTabReader } from '@/reader/tabReader'
import { isLoggedIn } from '@/user/userQueries'
import { setAccessGateOccupied } from '@/user/UserEventNames'

export type WorkspaceView = 'home' | 'workspace'

export type AiOverlayOrigin = {
  x: number
  y: number
}

export type AiAccessChoiceMode = 'need-login' | 'quota'

const MIN_COLUMN_RATIO = 0.12

const workspaceTabBookshelfId = (tab: TabContent | undefined) => {
  const value = tab?.payload?.bookshelfId
  return typeof value === 'number' ? value : null
}

const createTab = (input?: OpenTabInput): TabContent => ({
  id: getUuid(),
  type: input?.type ?? 'resource',
  title: input?.title,
  cover: input?.cover,
  url: input?.url,
  payload: input?.payload,
})

const createColumn = (tabIds: string[], activeTabId: string | null, widthRatio = 1): WorkspaceColumn => ({
  id: getUuid(),
  tabIds,
  activeTabId,
  widthRatio,
})

const scaleColumnRatios = (columns: WorkspaceColumn[], scale: number) => {
  return columns.map((column) => ({
    ...column,
    widthRatio: column.widthRatio * scale,
  }))
}

const redistribute = (columns: WorkspaceColumn[]) => {
  const total = columns.reduce((sum, column) => sum + column.widthRatio, 0)
  if (columns.length === 0) {
    return columns
  }
  if (total <= 0) {
    const widthRatio = 1 / columns.length
    return columns.map((column) => ({ ...column, widthRatio }))
  }
  return columns.map((column) => ({
    ...column,
    widthRatio: column.widthRatio / total,
  }))
}

export const useWorkspaceStore = defineStore('workspace', () => {
  const initialTab = createTab()
  const initialColumn = createColumn([initialTab.id], initialTab.id)

  const view = ref<WorkspaceView>('home')
  const hasOpenedWorkspace = ref(false)
  const isColdStartPending = ref(true)
  const isShelfFromWorkspace = ref(false)
  const isExitSettling = ref(false)
  let exitToken = 0
  const tabs = ref<Record<string, TabContent>>({ [initialTab.id]: initialTab })
  const columns = ref<WorkspaceColumn[]>([initialColumn])
  const activeColumnId = ref<string | null>(initialColumn.id)
  const sidebarOpenByColumn = ref<Record<string, boolean>>({})
  const showAi = ref(false)
  const aiCitationReturn = ref(false)
  const aiSheetDiscardNonce = ref(0)
  const aiDraft = ref<AiDraft | null>(null)
  const aiDraftRevision = ref(0)
  const showAiModelSettings = ref(false)
  const showAiLanguageSettings = ref(false)
  const showAiAccessChoice = ref(false)
  const aiAccessChoiceMode = ref<AiAccessChoiceMode>('need-login')
  const showLogin = ref(false)
  const aiOverlayOrigin = ref<AiOverlayOrigin | null>(null)

  const activeColumn = computed(
    () => columns.value.find((column) => column.id === activeColumnId.value) ?? null,
  )

  const getColumn = (columnId: string) => {
    return columns.value.find((column) => column.id === columnId)
  }

  const getColumnTabs = (columnId: string) => {
    const column = getColumn(columnId)
    if (!column) {
      return []
    }
    return column.tabIds.flatMap((tabId) => {
      const tab = tabs.value[tabId]
      return tab ? [tab] : []
    })
  }

  const setActiveColumn = (columnId: string) => {
    if (getColumn(columnId)) {
      activeColumnId.value = columnId
    }
  }

  const setActiveTab = (columnId: string, tabId: string) => {
    const column = getColumn(columnId)
    if (!column?.tabIds.includes(tabId)) {
      return
    }
    columns.value = columns.value.map((item) =>
      item.id === columnId ? { ...item, activeTabId: tabId } : item,
    )
    activeColumnId.value = columnId
  }

  const addColumn = (afterColumnId?: string, input?: OpenTabInput) => {
    const tab = createTab(input)
    tabs.value = { ...tabs.value, [tab.id]: tab }
    const count = columns.value.length + 1
    const scaled = scaleColumnRatios(columns.value, (count - 1) / count)
    const column = createColumn([tab.id], tab.id, 1 / count)
    const anchorId = afterColumnId ?? activeColumnId.value
    const insertIndex = scaled.findIndex((item) => item.id === anchorId)
    columns.value =
      insertIndex === -1
        ? [...scaled, column]
        : [...scaled.slice(0, insertIndex + 1), column, ...scaled.slice(insertIndex + 1)]
    activeColumnId.value = column.id
    return column.id
  }

  const finishRemoveColumn = (columnId: string) => {
    const column = getColumn(columnId)
    if (!column) {
      return
    }
    if (columns.value.length === 1) {
      exitWorkspace()
      return
    }

    const leftoverTabs = { ...tabs.value }
    for (const tabId of column.tabIds) {
      delete leftoverTabs[tabId]
    }

    tabs.value = leftoverTabs
    const remaining = redistribute(columns.value.filter((item) => item.id !== columnId))
    columns.value = remaining
    const { [columnId]: _closedSidebar, ...restSidebar } = sidebarOpenByColumn.value
    sidebarOpenByColumn.value = restSidebar
    if (activeColumnId.value === columnId) {
      activeColumnId.value = remaining[0]?.id ?? null
    }
  }

  const removeColumn = (columnId: string) => {
    const column = getColumn(columnId)
    if (!column) {
      return
    }
    // The last column slides back to the shelf. Keep its readers until that
    // transition ends so the page does not go blank on the first frame.
    if (columns.value.length > 1) {
      for (const tabId of column.tabIds) {
        void disposeTabReader(tabId)
      }
    }
    finishRemoveColumn(columnId)
  }

  const isLeadingColumn = (columnId?: string) => {
    return !!columnId && columns.value[0]?.id === columnId
  }

  const isSidebarOpen = (columnId: string) => {
    return sidebarOpenByColumn.value[columnId] === true
  }

  const setSidebarOpen = (columnId: string, isOpen: boolean) => {
    if (!getColumn(columnId) || isSidebarOpen(columnId) === isOpen) {
      return
    }
    sidebarOpenByColumn.value = {
      ...sidebarOpenByColumn.value,
      [columnId]: isOpen,
    }
  }

  const toggleSidebar = (columnId: string) => {
    setSidebarOpen(columnId, !isSidebarOpen(columnId))
  }

  const closeSidebar = (columnId: string) => {
    setSidebarOpen(columnId, false)
  }

  const addTab = (columnId: string, input?: OpenTabInput) => {
    const column = getColumn(columnId)
    if (!column) {
      return null
    }

    const bookshelfId = input?.payload?.bookshelfId
    if (typeof bookshelfId === 'number') {
      const existingId = column.tabIds.find(
        (tabId) => workspaceTabBookshelfId(tabs.value[tabId]) === bookshelfId,
      )
      if (existingId) {
        setActiveTab(columnId, existingId)
        return existingId
      }
    }

    const urlKey = getTabUrlKey(input?.url)
    if (urlKey) {
      const existingId = column.tabIds.find((tabId) => getTabUrlKey(tabs.value[tabId]?.url) === urlKey)
      if (existingId) {
        setActiveTab(columnId, existingId)
        return existingId
      }
    }

    const tab = createTab(input)
    tabs.value = { ...tabs.value, [tab.id]: tab }
    columns.value = columns.value.map((item) =>
      item.id === columnId
        ? { ...item, tabIds: [...item.tabIds, tab.id], activeTabId: tab.id }
        : item,
    )
    activeColumnId.value = columnId
    return tab.id
  }

  const finishCloseTab = (columnId: string, tabId: string) => {
    const column = getColumn(columnId)
    if (!column?.tabIds.includes(tabId)) {
      return
    }
    if (column.tabIds.length === 1) {
      removeColumn(columnId)
      return
    }

    const index = column.tabIds.indexOf(tabId)
    const remainingIds = column.tabIds.filter((id) => id !== tabId)
    const nextActive =
      column.activeTabId === tabId
        ? (remainingIds[index] ?? remainingIds[index - 1] ?? remainingIds[0] ?? null)
        : column.activeTabId

    const { [tabId]: _removed, ...rest } = tabs.value
    tabs.value = rest
    columns.value = columns.value.map((item) =>
      item.id === columnId ? { ...item, tabIds: remainingIds, activeTabId: nextActive } : item,
    )
  }

  const closeTab = (columnId: string, tabId: string) => {
    const column = getColumn(columnId)
    if (!column?.tabIds.includes(tabId)) {
      return
    }
    if (column.tabIds.length === 1) {
      removeColumn(columnId)
      return
    }
    void disposeTabReader(tabId)
    finishCloseTab(columnId, tabId)
  }

  const updateTab = (tabId: string, patch: Omit<Partial<TabContent>, 'id'>) => {
    const current = tabs.value[tabId]
    if (!current) {
      return
    }
    tabs.value = {
      ...tabs.value,
      [tabId]: {
        ...current,
        ...patch,
        id: current.id,
      },
    }
  }

  const resizeColumns = (leftId: string, rightId: string, leftRatio: number, _rightRatio: number) => {
    const left = getColumn(leftId)
    const right = getColumn(rightId)
    if (!left || !right) {
      return
    }
    const total = left.widthRatio + right.widthRatio
    const min = Math.min(MIN_COLUMN_RATIO, total / 2)
    const nextLeft = Math.min(total - min, Math.max(min, leftRatio))
    const nextRight = total - nextLeft
    columns.value = columns.value.map((column) => {
      if (column.id === leftId) {
        return { ...column, widthRatio: nextLeft }
      }
      if (column.id === rightId) {
        return { ...column, widthRatio: nextRight }
      }
      return column
    })
  }

  const openAi = (draft?: AiDraft) => {
    if (draft) {
      aiDraft.value = draft
      aiDraftRevision.value += 1
    }
    showAi.value = true
  }

  const closeAi = () => {
    showAi.value = false
  }

  const beginAiCitationReturn = () => {
    aiCitationReturn.value = true
    showAi.value = false
  }

  const clearAiCitationReturn = () => {
    aiCitationReturn.value = false
  }

  const discardAiCitationReturn = () => {
    aiCitationReturn.value = false
    showAi.value = false
    aiSheetDiscardNonce.value += 1
  }

  const toggleAi = () => {
    showAi.value = !showAi.value
  }

  type WorkspaceAccessGate = 'login' | 'access' | 'model' | 'language'

  const closeWorkspaceAccessGates = (keep?: WorkspaceAccessGate) => {
    if (keep !== 'login') {
      showLogin.value = false
    }
    if (keep !== 'access') {
      showAiAccessChoice.value = false
    }
    if (keep !== 'model') {
      showAiModelSettings.value = false
    }
    if (keep !== 'language') {
      showAiLanguageSettings.value = false
    }
  }

  const markAccessGateOpen = () => {
    setAccessGateOccupied(true)
  }

  const openAiModelSettings = (origin?: AiOverlayOrigin) => {
    closeWorkspaceAccessGates('model')
    markAccessGateOpen()
    aiOverlayOrigin.value = origin ?? null
    showAiModelSettings.value = true
  }

  const closeAiModelSettings = () => {
    showAiModelSettings.value = false
  }

  const openAiLanguageSettings = (origin?: AiOverlayOrigin) => {
    closeWorkspaceAccessGates('language')
    markAccessGateOpen()
    aiOverlayOrigin.value = origin ?? null
    showAiLanguageSettings.value = true
  }

  const closeAiLanguageSettings = () => {
    showAiLanguageSettings.value = false
  }

  const openAiAccessChoice = (
    origin?: AiOverlayOrigin | { mode?: AiAccessChoiceMode },
  ) => {
    const mode = origin && 'mode' in origin ? origin.mode : undefined
    const point = origin && 'x' in origin && 'y' in origin ? { x: origin.x, y: origin.y } : null
    const requested = mode ?? 'need-login'
    closeWorkspaceAccessGates('access')
    markAccessGateOpen()
    aiAccessChoiceMode.value = requested === 'quota' && !isLoggedIn() ? 'need-login' : requested
    aiOverlayOrigin.value = point
    showAiAccessChoice.value = true
  }

  const closeAiAccessChoice = () => {
    showAiAccessChoice.value = false
    aiAccessChoiceMode.value = 'need-login'
  }

  const openLogin = (origin?: AiOverlayOrigin) => {
    closeWorkspaceAccessGates('login')
    markAccessGateOpen()
    aiOverlayOrigin.value = origin ?? null
    showLogin.value = true
  }

  const dismissAccessOverlays = () => {
    closeWorkspaceAccessGates()
  }

  const closeLogin = () => {
    showLogin.value = false
  }

  const finishColdStart = () => {
    isColdStartPending.value = false
  }

  const showHome = () => {
    view.value = 'home'
  }

  const showBookshelf = () => {
    if (hasOpenedWorkspace.value) {
      isShelfFromWorkspace.value = true
    }
    showHome()
  }

  const showWorkspace = () => {
    exitToken += 1
    isExitSettling.value = false
    isShelfFromWorkspace.value = false
    view.value = 'workspace'
    hasOpenedWorkspace.value = true
  }

  const resetWorkspace = () => {
    const tab = createTab()
    const column = createColumn([tab.id], tab.id)
    tabs.value = { [tab.id]: tab }
    columns.value = [column]
    activeColumnId.value = column.id
    sidebarOpenByColumn.value = {}
    showAi.value = false
    aiCitationReturn.value = false
    aiSheetDiscardNonce.value += 1
  }

  const disposeReaders = (leftover: readonly { id: string; disposed?: boolean }[]) => {
    const pending: Promise<void>[] = []
    for (const reader of leftover) {
      const live = ReaderHub.getReader(reader.id)
      if (!live || reader.disposed || live.disposed) {
        continue
      }
      pending.push(ReaderHub.disposeReader(live).then(() => undefined))
    }
    return Promise.all(pending).then(() => undefined)
  }

  const exitWorkspace = () => {
    const token = ++exitToken
    isShelfFromWorkspace.value = false
    hasOpenedWorkspace.value = false
    isExitSettling.value = true
    showHome()
    const readersAtExit = [...ReaderHub.readers]
    return new Promise<void>((resolve) => {
      setTimeout(() => {
        if (token !== exitToken) {
          resolve()
          return
        }
        const disposing = disposeReaders(readersAtExit)
        resetWorkspace()
        isExitSettling.value = false
        void disposing.then(() => resolve())
      }, pageExitHoldMs())
    })
  }

  return {
    view,
    hasOpenedWorkspace,
    isColdStartPending,
    isShelfFromWorkspace,
    isExitSettling,
    tabs,
    columns,
    activeColumnId,
    activeColumn,
    showAi,
    aiCitationReturn,
    aiSheetDiscardNonce,
    aiDraft,
    aiDraftRevision,
    showAiModelSettings,
    showAiLanguageSettings,
    showAiAccessChoice,
    aiAccessChoiceMode,
    showLogin,
    aiOverlayOrigin,
    getColumn,
    getColumnTabs,
    setActiveColumn,
    setActiveTab,
    addColumn,
    removeColumn,
    addTab,
    closeTab,
    closeSection: removeColumn,
    updateTab,
    resizeColumns,
    isLeadingColumn,
    isSidebarOpen,
    toggleSidebar,
    closeSidebar,
    openAi,
    closeAi,
    beginAiCitationReturn,
    clearAiCitationReturn,
    discardAiCitationReturn,
    toggleAi,
    openAiModelSettings,
    closeAiModelSettings,
    openAiLanguageSettings,
    closeAiLanguageSettings,
    openAiAccessChoice,
    closeAiAccessChoice,
    openLogin,
    closeLogin,
    dismissAccessOverlays,
    finishColdStart,
    showHome,
    showBookshelf,
    showWorkspace,
    exitWorkspace,
  }
})
