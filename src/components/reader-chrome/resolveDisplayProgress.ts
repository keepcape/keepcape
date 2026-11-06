import type { Progress, Reader } from '@foxycape/core/kernal'

const toRatio = (progress?: Progress | null) => {
  if (!progress) {
    return undefined
  }
  const total = progress.total
  const current = progress.current
  if (typeof current !== 'number' || !Number.isFinite(current)) {
    return undefined
  }
  if (typeof total !== 'number' || !Number.isFinite(total) || total === 0) {
    return undefined
  }
  const ratio = current / total
  if (!Number.isFinite(ratio)) {
    return undefined
  }
  return Math.min(1, Math.max(0, ratio))
}

export const resolveDisplayProgress = (precise?: Progress | null, cached?: Progress | null) => {
  const preciseRatio = toRatio(precise)
  const cachedRatio = toRatio(cached)
  if (preciseRatio != null && preciseRatio > 0) {
    return precise
  }
  if ((preciseRatio == null || preciseRatio === 0) && cachedRatio != null && cachedRatio > 0) {
    return cached
  }
  return precise ?? cached ?? null
}

export const resolveDisplayProgressRatio = (precise?: Progress | null, cached?: Progress | null) =>
  toRatio(resolveDisplayProgress(precise, cached)) ?? 0

export const applyStoredReadingProgress = (
  reader: Pick<Reader, 'context'>,
  stored?: Progress | null,
) => {
  if (!stored || !reader.context) {
    return
  }
  reader.context.progress = stored
}
