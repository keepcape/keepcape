import { computed } from 'vue'
import { useLocale } from '@/i18n'
import { formatDisplayDate } from '@/lib/formatDisplayDate'

export const useDisplayDate = (getStamp: () => string | number | Date | undefined) => {
  const { t, language } = useLocale()
  return computed(() => {
    const stamp = getStamp()
    if (stamp == null || stamp === '') {
      return { label: '', title: '' }
    }
    return formatDisplayDate(stamp, {
      locale: language.value,
      todayLabel: t('reader.dateToday', 'Today'),
      yesterdayLabel: t('reader.dateYesterday', 'Yesterday'),
    })
  })
}
