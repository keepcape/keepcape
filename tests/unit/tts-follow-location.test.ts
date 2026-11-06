import { describe, expect, it } from 'vitest'
import {
  relationFromReadingSpans,
  resolveFollowFromRelation,
  shouldPauseTtsFollowOnProgress,
  shouldSyncTtsToLocation,
  visibleFromRelation,
} from '@/services/tts/ttsFollowLocation'

describe('relationFromReadingSpans', () => {
  it('treats a viewport above the highlight as before it', () => {
    expect(
      relationFromReadingSpans({ start: 400, end: 460 }, { start: 0, end: 300 }),
    ).toBe('before-highlight')
  })

  it('treats a viewport below the highlight as after it', () => {
    expect(
      relationFromReadingSpans({ start: 80, end: 140 }, { start: 400, end: 700 }),
    ).toBe('after-highlight')
  })

  it('treats an overlapping viewport as at the highlight', () => {
    expect(
      relationFromReadingSpans({ start: 200, end: 260 }, { start: 0, end: 300 }),
    ).toBe('at-highlight')
  })
})

describe('resolveFollowFromRelation', () => {
  it('keeps following only while the highlight is still on screen', () => {
    expect(resolveFollowFromRelation('at-highlight')).toBe(true)
  })

  it('stops following after the user leaves the highlight in either direction', () => {
    expect(resolveFollowFromRelation('before-highlight')).toBe(false)
    expect(resolveFollowFromRelation('after-highlight')).toBe(false)
  })

  it('does not change follow state when visibility is unknown', () => {
    expect(resolveFollowFromRelation('unknown', true)).toBe(true)
    expect(resolveFollowFromRelation('unknown', false)).toBe(false)
  })
})

describe('shouldSyncTtsToLocation', () => {
  it('follows when the user was watching and speech leaves the viewport', () => {
    expect(
      shouldSyncTtsToLocation({
        allowSync: true,
        forceSync: false,
        relation: 'before-highlight',
      }),
    ).toBe(true)
    expect(
      shouldSyncTtsToLocation({
        allowSync: true,
        forceSync: false,
        relation: 'after-highlight',
      }),
    ).toBe(true)
  })

  it('does not yank when the user has scrolled away', () => {
    expect(
      shouldSyncTtsToLocation({
        allowSync: false,
        forceSync: false,
        relation: 'before-highlight',
      }),
    ).toBe(false)
    expect(
      shouldSyncTtsToLocation({
        allowSync: false,
        forceSync: false,
        relation: 'after-highlight',
      }),
    ).toBe(false)
  })

  it('does not jump while the highlight is already on screen', () => {
    expect(
      shouldSyncTtsToLocation({
        allowSync: true,
        forceSync: false,
        relation: 'at-highlight',
      }),
    ).toBe(false)
  })

  it('force-sync always jumps, including unknown and already-on-screen', () => {
    expect(
      shouldSyncTtsToLocation({
        allowSync: false,
        forceSync: true,
        relation: 'unknown',
      }),
    ).toBe(true)
    expect(
      shouldSyncTtsToLocation({
        allowSync: false,
        forceSync: true,
        relation: 'after-highlight',
      }),
    ).toBe(true)
    expect(
      shouldSyncTtsToLocation({
        allowSync: false,
        forceSync: true,
        relation: 'at-highlight',
      }),
    ).toBe(true)
  })
})

describe('shouldPauseTtsFollowOnProgress', () => {
  it('pauses when from is missing so click page turns still stop follow', () => {
    expect(shouldPauseTtsFollowOnProgress(undefined)).toBe(true)
  })

  it('pauses for user navigation sources', () => {
    expect(shouldPauseTtsFollowOnProgress('mouse')).toBe(true)
    expect(shouldPauseTtsFollowOnProgress('toc')).toBe(true)
    expect(shouldPauseTtsFollowOnProgress('drag')).toBe(true)
  })

  it('does not pause for tts follow or restore', () => {
    expect(shouldPauseTtsFollowOnProgress('tts')).toBe(false)
    expect(shouldPauseTtsFollowOnProgress('restore')).toBe(false)
  })
})

describe('visibleFromRelation', () => {
  it('maps overlap to visible', () => {
    expect(visibleFromRelation('at-highlight')).toBe('visible')
    expect(visibleFromRelation('before-highlight')).toBe('hidden')
    expect(visibleFromRelation('after-highlight')).toBe('hidden')
  })
})
