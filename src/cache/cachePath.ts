import type { IFileVisitor } from '@/fileVisitor/IFileVisitor'
import { placeInCache } from '@/lib/cachePath'

export { joinCachePath, placeInCache } from '@/lib/cachePath'

export const resolveCachePath = async (
  visitor: Pick<IFileVisitor, 'getCacheDirectory'> | undefined,
  relative: string,
) => {
  const name = relative.trim()
  if (!name) {
    return ''
  }
  if (!visitor) {
    return name
  }
  const cacheDir = (await visitor.getCacheDirectory())?.trim() ?? ''
  return placeInCache(cacheDir, name)
}
