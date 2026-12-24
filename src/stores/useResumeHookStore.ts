import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { BookshelfItem } from '@/bookshelf/types'
import type { ResumeHookDeps } from '@/bookshelf/resumeHook/generateResumeHook'
import { resumeGapAnchor, shouldShowResumeHook } from '@/bookshelf/resumeHook/sessionSpan'
import type { ResumeHookText } from '@/bookshelf/resumeHook/types'

export const useResumeHookStore = defineStore('resume-hook', () => {
  const hooks = ref<Record<string, ResumeHookText>>({})
  const inflight = new Map<string, Promise<void>>()

  const visibleHook = (simpleId: string | undefined, lastReadDate?: number, now = Date.now()) => {
    const id = simpleId?.trim()
    if (!id) {
      return undefined
    }
    const item = hooks.value[id]
    if (!item) {
      return undefined
    }
    if (!shouldShowResumeHook(resumeGapAnchor(item.endedAt, lastReadDate), now)) {
      return undefined
    }
    return item
  }

  const cardHookItem = (
    resource: Pick<BookshelfItem, 'simpleId' | 'lastReadDate' | 'progress' | 'manualReadStatus'>,
  ) => {
    // if (deriveReadStatus(resource) !== 'reading') {
    //   return undefined
    // }
    return visibleHook(resource.simpleId, resource.lastReadDate)
  }

  const cardHook = (resource: Pick<BookshelfItem, 'simpleId' | 'lastReadDate' | 'progress' | 'manualReadStatus'>) =>
    cardHookItem(resource)?.hook?.trim() ?? ''

  const dropHook = (id: string) => {
    if (!hooks.value[id]) {
      return
    }
    const next = { ...hooks.value }
    delete next[id]
    hooks.value = next
  }

  const ensure = async (deps: ResumeHookDeps, simpleId?: string) => {
    const id = simpleId?.trim()
    if (!id) {
      return
    }
    const pending = inflight.get(id)
    if (pending) {
      await pending
      return
    }
    const run = (async () => {
      try {
        const { loadOrGenerateResumeHook } = await import('@/bookshelf/resumeHook/generateResumeHook')
        const next = await loadOrGenerateResumeHook(deps, id)
        if (next) {
          hooks.value = { ...hooks.value, [id]: next }
        } else {
          dropHook(id)
        }
      } catch {
        // Keep the shelf usable when recap generation fails.
      }
    })()
    inflight.set(id, run)
    try {
      await run
    } finally {
      inflight.delete(id)
    }
  }

  return {
    hooks,
    visibleHook,
    cardHookItem,
    cardHook,
    ensure,
  }
})
