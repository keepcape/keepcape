type Translate = (key: string, fallback: string, named?: Record<string, string | number>) => string

export type NavProgressLike = {
  type?: string
  current?: number
  total?: number
} | null

export const formatNavChapterLabel = (nav: NavProgressLike, t: Translate) => {
  if (!nav || nav.type !== 'navpoint') {
    return ''
  }
  const current = nav.current
  const total = nav.total
  if (
    typeof current !== 'number' ||
    typeof total !== 'number' ||
    !Number.isFinite(current) ||
    !Number.isFinite(total) ||
    current < 0 ||
    total <= 1
  ) {
    return ''
  }
  return t('reader.chapterIndex', 'Ch. {current} / {total}', {
    current: current + 1,
    total,
  })
}
