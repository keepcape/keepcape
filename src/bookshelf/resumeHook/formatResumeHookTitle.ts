import type { ResumeHookText } from './types'

type Translate = (key: string, fallback: string) => string

export const formatResumeHookTitle = (
  hook: Pick<ResumeHookText, 'recap' | 'hook'> | undefined,
  t: Translate,
) => {
  const recap = hook?.recap?.trim() ?? ''
  const next = hook?.hook?.trim() ?? ''
  const lines: string[] = []
  if (recap) {
    lines.push(`${t('bookshelf.resumeHookRecap', 'Last time')} · ${recap}`)
  }
  if (next) {
    lines.push(`${t('bookshelf.resumeHookNext', 'Up next')} · ${next}`)
  }
  return lines.length > 0 ? lines.join('\n') : undefined
}
