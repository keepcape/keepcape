import type { Progress, Reader } from '@foxycape/core/kernal'

export const applyStoredReadingProgress = (
  reader: Pick<Reader, 'context'>,
  stored?: Progress | null,
) => {
  if (!stored || !reader.context) {
    return
  }
  reader.context.progress = stored
}
