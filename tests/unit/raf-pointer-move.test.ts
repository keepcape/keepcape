import { describe, expect, it, vi } from 'vitest'
import { createRafMove } from '@/components/ui/panel-resizer/rafPointerMove'

describe('createRafMove', () => {
  it('applies only the latest value once per animation frame', () => {
    vi.useFakeTimers()
    const rafQueue: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      rafQueue.push(callback)
      return rafQueue.length
    })
    vi.stubGlobal('cancelAnimationFrame', (id: number) => {
      rafQueue[id - 1] = () => undefined
    })

    const applied: number[] = []
    const move = createRafMove((value: number) => {
      applied.push(value)
    })
    move.schedule(1)
    move.schedule(2)
    move.schedule(3)
    expect(applied).toEqual([])
    rafQueue[0]?.(0)
    expect(applied).toEqual([3])

    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('flushes the pending value immediately', () => {
    const applied: number[] = []
    const move = createRafMove((value: number) => {
      applied.push(value)
    })
    move.schedule(8)
    move.flush()
    expect(applied).toEqual([8])
  })
})
