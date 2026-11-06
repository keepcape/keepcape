import { describe, expect, it } from 'vitest'
import {
  resolveTtsListenLayer,
  shouldParkTtsWhenFulltextChanges,
} from '@/services/tts/parkTtsForFulltext'

describe('shouldParkTtsWhenFulltextChanges', () => {
  it('parks when listen-aloud is already on and translation is turning on', () => {
    expect(
      shouldParkTtsWhenFulltextChanges({
        ttsActive: true,
        turningOn: true,
        translating: false,
      }),
    ).toBe(true)
  })

  it('does not cancel a quiet reader when translation starts', () => {
    expect(
      shouldParkTtsWhenFulltextChanges({
        ttsActive: false,
        turningOn: true,
        translating: true,
      }),
    ).toBe(false)
  })

  it('lets an already-translated mode switch restart immediately', () => {
    expect(
      shouldParkTtsWhenFulltextChanges({
        ttsActive: true,
        turningOn: false,
        translating: false,
      }),
    ).toBe(false)
  })
})

describe('resolveTtsListenLayer', () => {
  it('stays on the original after translation is turned off', () => {
    expect(
      resolveTtsListenLayer({
        fulltextEnabled: false,
        displayMode: 'only-translation',
        preferTranslation: true,
      }),
    ).toBe(false)
  })

  it('follows translation-only mode once the page is ready', () => {
    expect(
      resolveTtsListenLayer({
        fulltextEnabled: true,
        displayMode: 'only-translation',
        preferTranslation: false,
      }),
    ).toBe(true)
  })

  it('switches to translation in side-by-side when that is what the listener asked for', () => {
    expect(
      resolveTtsListenLayer({
        fulltextEnabled: true,
        displayMode: 'internal-comparison',
        preferTranslation: true,
      }),
    ).toBe(true)
  })
})
