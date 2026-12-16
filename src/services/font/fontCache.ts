import { cacheDirectorySize, deleteCacheDirectory, type ICacheFeature } from '@/cache'
import { FONT_PREVIEW_DIR } from './FontPreview'
import { IMPORTED_FONT_DIR } from './importedFontDir'
import {
  CURRENT_FONT_KEY,
  FONTS_TABLE,
  IMPORTED_FONTS_TABLE,
  loadCurrentFontRecord,
} from './fontStorage'

export const fontCacheFeature: ICacheFeature = {
  id: 'fonts',
  relative: IMPORTED_FONT_DIR,
  isSafe: false,
  measure: async ({ fileVisitor, resolvePath }) => {
    const imported = await cacheDirectorySize(fileVisitor, await resolvePath(IMPORTED_FONT_DIR))
    const preview = await cacheDirectorySize(fileVisitor, await resolvePath(FONT_PREVIEW_DIR))
    return imported + preview
  },
  clear: async ({ fileVisitor, resolvePath, storage }) => {
    await deleteCacheDirectory(fileVisitor, await resolvePath(IMPORTED_FONT_DIR))
    await deleteCacheDirectory(fileVisitor, await resolvePath(FONT_PREVIEW_DIR))
    await storage.kv.dropTable(IMPORTED_FONTS_TABLE)
    const current = await loadCurrentFontRecord(storage.kv)
    if (current?.source === 'imported') {
      await storage.kv.delete(FONTS_TABLE, CURRENT_FONT_KEY)
    }
  },
}
