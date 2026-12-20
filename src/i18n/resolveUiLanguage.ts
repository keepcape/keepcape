export type UiLanguagePorts = {
  locale?: { getCurrentLanguage: () => string }
  device?: { getLanguage: () => string }
}

export const resolveUiLanguage = (ports?: UiLanguagePorts) => {
  if (!ports) {
    return 'en-US'
  }
  return (
    ports.locale?.getCurrentLanguage() ||
    ports.device?.getLanguage() ||
    'en-US'
  )
}
