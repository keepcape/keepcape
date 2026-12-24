import { computed } from 'vue'
import { useLocale } from '@/i18n'
import { resolveUiTextDirection } from '@/reader-api/textDirection'

export {
  BOOK_LAYOUT_DIR_KEY,
  BOOK_TEXT_DIR_KEY,
  resolveElementTextDirection,
  resolveUiTextDirection,
  type BookTextDirection,
} from '@/reader-api/textDirection'

export const useUiTextDirection = () => {
  const { language } = useLocale()
  return computed(() => {
    void language.value
    return resolveUiTextDirection()
  })
}
