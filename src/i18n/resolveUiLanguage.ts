import { getHostContext, hasHostContext } from '@/hostContext'

export const resolveUiLanguage = () => {
  if (!hasHostContext()) {
    return 'en-US'
  }
  const { settings, locale, device } = getHostContext()
  return (
    settings.appearance.language.trim() ||
    locale.getCurrentLanguage() ||
    device.getLanguage() ||
    'en-US'
  )
}
