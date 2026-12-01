import { describe, expect, it, vi } from 'vitest'
import { reactive } from 'vue'
import { createMobileHistoryStack, type HistoryTarget } from '@/composables/useMobileHistoryStack'

type HistoryStatePayload = {
  lhxid: string
  previousId?: string
}

const createHarness = (onBackToHome?: () => void) => {
  const stack: Array<HistoryStatePayload | null> = [null]
  const listeners = new Set<(event: PopStateEvent) => void>()

  const historyApi = {
    get state() {
      return stack[stack.length - 1] ?? null
    },
    pushState: (data: unknown) => {
      stack.push(data as HistoryStatePayload)
    },
    back: () => {
      if (stack.length <= 1) {
        return
      }
      stack.pop()
    },
  }

  const win = {
    addEventListener: (_type: 'popstate', listener: (event: PopStateEvent) => void) => {
      listeners.add(listener)
    },
    removeEventListener: (_type: 'popstate', listener: (event: PopStateEvent) => void) => {
      listeners.delete(listener)
    },
  }

  let idSeq = 0
  const history = createMobileHistoryStack({
    getHistory: () => historyApi,
    getWindow: () => win,
    createId: () => `id-${++idSeq}`,
    onBackToHome,
  })

  const dispatchPopstate = () => {
    const event = { state: historyApi.state } as PopStateEvent
    for (const listener of listeners) {
      listener(event)
    }
  }

  return {
    history,
    historyApi,
    stack,
    dispatchPopstate,
    pushedCount: () => stack.length - 1,
  }
}

describe('createMobileHistoryStack', () => {
  it('does not push a second entry for a target that is still open', () => {
    const harness = createHarness()
    const target: HistoryTarget = {}
    const close = vi.fn()

    harness.history.pushHistoryState(target, close)
    harness.history.pushHistoryState(target, close)

    expect(harness.pushedCount()).toBe(1)
    expect(harness.historyApi.state).toEqual({ lhxid: 'id-1', previousId: undefined })
    expect(target.closed).toBe(false)
    expect(close).not.toHaveBeenCalled()
  })

  it('pushes once on open and does not call close', () => {
    const harness = createHarness()
    const target: HistoryTarget = {}
    const close = vi.fn()

    harness.history.pushHistoryState(target, close)

    expect(harness.pushedCount()).toBe(1)
    expect(harness.historyApi.state).toEqual({ lhxid: 'id-1', previousId: undefined })
    expect(target.closed).toBe(false)
    expect(close).not.toHaveBeenCalled()
  })

  it('historyBack matches a target read from a reactive object', () => {
    const harness = createHarness()
    const target: HistoryTarget = {}
    const close = vi.fn()
    const stored = reactive({ history: target })

    harness.history.pushHistoryState(target, close)
    harness.history.historyBack(stored.history)

    expect(close).toHaveBeenCalledTimes(1)
    expect(target.closed).toBe(true)
    expect(harness.stack).toEqual([null])
  })

  it('historyBack closes the target and calls history.back', () => {
    const harness = createHarness()
    const target: HistoryTarget = {}
    const close = vi.fn()
    const back = vi.spyOn(harness.historyApi, 'back')

    harness.history.pushHistoryState(target, close)
    harness.history.historyBack(target)

    expect(close).toHaveBeenCalledTimes(1)
    expect(target.closed).toBe(true)
    expect(back).toHaveBeenCalledTimes(1)
    expect(harness.stack).toEqual([null])
  })

  it('hangs pushes while backing and flushes them after popstate completes', () => {
    const harness = createHarness()
    const first: HistoryTarget = {}
    const next: HistoryTarget = {}
    const closeFirst = vi.fn()
    const closeNext = vi.fn()

    harness.history.pushHistoryState(first, closeFirst)
    harness.history.historyBack(first)
    harness.history.pushHistoryState(next, closeNext)

    expect(closeFirst).toHaveBeenCalledTimes(1)
    expect(closeNext).not.toHaveBeenCalled()
    expect(harness.pushedCount()).toBe(0)

    harness.dispatchPopstate()

    expect(harness.pushedCount()).toBe(1)
    expect(harness.historyApi.state).toEqual({ lhxid: 'id-2', previousId: undefined })
    expect(next.closed).toBe(false)
    expect(closeNext).not.toHaveBeenCalled()
  })

  it('system popstate closes only the matching layer', () => {
    const harness = createHarness()
    const outer: HistoryTarget = {}
    const inner: HistoryTarget = {}
    const closeOuter = vi.fn()
    const closeInner = vi.fn()

    harness.history.pushHistoryState(outer, closeOuter)
    harness.history.pushHistoryState(inner, closeInner)
    expect(harness.pushedCount()).toBe(2)

    harness.historyApi.back()
    harness.dispatchPopstate()

    expect(closeInner).toHaveBeenCalledTimes(1)
    expect(inner.closed).toBe(true)
    expect(closeOuter).not.toHaveBeenCalled()
    expect(outer.closed).toBe(false)
    expect(harness.historyApi.state).toEqual({ lhxid: 'id-1', previousId: undefined })
  })

  it('opening notes after the toolbar history layer closes keeps the note editor', () => {
    const harness = createHarness()
    const toolbar: HistoryTarget = {}
    const notes: HistoryTarget = {}
    const closeToolbar = vi.fn()
    const closeNotes = vi.fn()

    harness.history.pushHistoryState(toolbar, closeToolbar)
    harness.history.historyBack(toolbar)
    harness.history.pushHistoryState(notes, closeNotes)
    harness.dispatchPopstate()

    expect(closeToolbar).toHaveBeenCalledTimes(1)
    expect(closeNotes).not.toHaveBeenCalled()
    expect(notes.closed).toBe(false)
    expect(harness.pushedCount()).toBe(1)
  })

  it('historyBack of a lower layer closes layers above it', () => {
    const harness = createHarness()
    const more: HistoryTarget = {}
    const settings: HistoryTarget = {}
    const closeMore = vi.fn()
    const closeSettings = vi.fn()

    harness.history.pushHistoryState(more, closeMore)
    harness.history.pushHistoryState(settings, closeSettings)
    harness.history.historyBack(more)

    expect(closeSettings).toHaveBeenCalledTimes(1)
    expect(closeMore).toHaveBeenCalledTimes(1)
    expect(settings.closed).toBe(true)
    expect(more.closed).toBe(true)
    expect(harness.stack).toEqual([null])
  })

  it('historyBack of a leftover sheet closes a session pushed after the detail closed', () => {
    const harness = createHarness()
    const actionSheet: HistoryTarget = {}
    const detail: HistoryTarget = {}
    const session: HistoryTarget = {}
    const closeActionSheet = vi.fn()
    const closeDetail = vi.fn()
    const closeSession = vi.fn()

    harness.history.pushHistoryState(actionSheet, closeActionSheet)
    harness.history.pushHistoryState(detail, closeDetail)
    harness.history.historyBack(detail)
    harness.dispatchPopstate()
    harness.history.pushHistoryState(session, closeSession)
    harness.history.historyBack(actionSheet)

    expect(closeSession).toHaveBeenCalledTimes(1)
    expect(closeActionSheet).toHaveBeenCalledTimes(1)
    expect(session.closed).toBe(true)
    expect(harness.stack).toEqual([null])
  })

  it('reopens the session when backing from the shelf and exits on the next back', () => {
    const onBackToHome = vi.fn()
    const harness = createHarness(onBackToHome)
    const session: HistoryTarget = {}
    let isShelfFromWorkspace = true
    const closeSession = vi.fn(() => {
      if (isShelfFromWorkspace) {
        isShelfFromWorkspace = false
        session.closed = false
        harness.history.pushHistoryState(session, closeSession)
        return
      }
    })

    harness.history.pushHistoryState(session, closeSession)
    harness.historyApi.back()
    harness.dispatchPopstate()

    expect(isShelfFromWorkspace).toBe(false)
    expect(onBackToHome).not.toHaveBeenCalled()
    expect(harness.pushedCount()).toBe(1)

    harness.historyApi.back()
    harness.dispatchPopstate()

    expect(closeSession).toHaveBeenCalledTimes(2)
    expect(onBackToHome).toHaveBeenCalledTimes(1)
    expect(harness.stack).toEqual([null])
  })

  it('exits remaining workspace when the user pops to the root', () => {
    const onBackToHome = vi.fn()
    const harness = createHarness(onBackToHome)
    const session: HistoryTarget = {}
    const closeSession = vi.fn()

    harness.history.pushHistoryState(session, closeSession)
    harness.historyApi.back()
    harness.dispatchPopstate()

    expect(closeSession).toHaveBeenCalledTimes(1)
    expect(onBackToHome).toHaveBeenCalledTimes(1)
    expect(harness.stack).toEqual([null])
  })

  it('does not back again after the target is already closed', () => {
    const harness = createHarness()
    const target: HistoryTarget = {}
    const close = vi.fn()
    const back = vi.spyOn(harness.historyApi, 'back')

    harness.history.pushHistoryState(target, close)
    harness.history.historyBack(target)
    harness.history.historyBack(target)

    expect(close).toHaveBeenCalledTimes(1)
    expect(back).toHaveBeenCalledTimes(1)
  })

  it('closes only the top layer when the browser state has no lhxid', () => {
    const onBackToHome = vi.fn()
    const harness = createHarness(onBackToHome)
    const lower: HistoryTarget = {}
    const closeLower = vi.fn()
    const top: HistoryTarget = {}
    const closeTop = vi.fn()
    const back = vi.spyOn(harness.historyApi, 'back')

    harness.history.pushHistoryState(lower, closeLower)
    harness.history.pushHistoryState(top, closeTop)
    harness.stack[harness.stack.length - 1] = null

    expect(harness.history.hasHistoryLayer()).toBe(true)
    expect(harness.history.popHistoryLayer()).toBe(true)

    expect(closeTop).toHaveBeenCalledTimes(1)
    expect(closeLower).not.toHaveBeenCalled()
    expect(back).not.toHaveBeenCalled()
    expect(onBackToHome).not.toHaveBeenCalled()
    expect(harness.history.hasHistoryLayer()).toBe(true)
  })

  it('backs one layer when the top state still has lhxid', () => {
    const onBackToHome = vi.fn()
    const harness = createHarness(onBackToHome)
    const lower: HistoryTarget = {}
    const closeLower = vi.fn()
    const top: HistoryTarget = {}
    const closeTop = vi.fn()
    const back = vi.spyOn(harness.historyApi, 'back')

    harness.history.pushHistoryState(lower, closeLower)
    harness.history.pushHistoryState(top, closeTop)

    expect(harness.history.popHistoryLayer()).toBe(true)
    harness.stack[harness.stack.length - 1] = null
    harness.dispatchPopstate()

    expect(closeTop).toHaveBeenCalledTimes(1)
    expect(closeLower).not.toHaveBeenCalled()
    expect(back).toHaveBeenCalledTimes(1)
    expect(onBackToHome).not.toHaveBeenCalled()
  })
})
