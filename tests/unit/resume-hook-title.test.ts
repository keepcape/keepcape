import { describe, expect, it } from 'vitest'
import { formatResumeHookTitle } from '@/bookshelf/resumeHook/formatResumeHookTitle'

const t = (key: string, fallback: string) => fallback

describe('formatResumeHookTitle', () => {
  it('returns undefined when both fields are empty', () => {
    expect(formatResumeHookTitle(undefined, t)).toBeUndefined()
    expect(formatResumeHookTitle({ recap: '  ', hook: '' }, t)).toBeUndefined()
  })

  it('formats recap only', () => {
    expect(formatResumeHookTitle({ recap: 'They left the city.', hook: '' }, t)).toBe(
      'Last time · They left the city.',
    )
  })

  it('formats hook only', () => {
    expect(formatResumeHookTitle({ recap: '', hook: 'A storm is coming.' }, t)).toBe(
      'Up next · A storm is coming.',
    )
  })

  it('joins recap and hook on separate lines', () => {
    expect(
      formatResumeHookTitle({ recap: 'They left the city.', hook: 'A storm is coming.' }, t),
    ).toBe('Last time · They left the city.\nUp next · A storm is coming.')
  })
})
