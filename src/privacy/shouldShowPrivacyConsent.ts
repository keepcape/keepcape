export const PRIVACY_CONSENT_STORAGE_KEY = 'keepcape.agreePrivacyPolicyState'

export const PRIVACY_CONSENT_AGREED = 'agreed'

export type PrivacyConsentCheck = {
  platform: string
  languageCode: string
  agreed: boolean
}

const normalizeLanguageCode = (language: string) =>
  language.trim().toLowerCase().replaceAll('_', '-')

/** `zh`, `zh-cn`, and `zh-hans` (including regions such as `zh-Hans-CN`). */
export const isPrivacyConsentLanguage = (language: string) => {
  const code = normalizeLanguageCode(language)
  return code === 'zh' || code.startsWith('zh-cn') || code.startsWith('zh-hans')
}

const asksPrivacyConsent = (platform: string) => platform === 'android' || platform === 'harmony'

export const shouldShowPrivacyConsent = ({ platform, languageCode, agreed }: PrivacyConsentCheck) => {
  if (!asksPrivacyConsent(platform) || agreed) {
    return false
  }
  return isPrivacyConsentLanguage(languageCode)
}

export const readPrivacyConsentAgreed = (storage: Pick<Storage, 'getItem'> | undefined) => {
  try {
    return storage?.getItem(PRIVACY_CONSENT_STORAGE_KEY) === PRIVACY_CONSENT_AGREED
  } catch {
    return false
  }
}

export const writePrivacyConsentAgreed = (storage: Pick<Storage, 'setItem'> | undefined) => {
  storage?.setItem(PRIVACY_CONSENT_STORAGE_KEY, PRIVACY_CONSENT_AGREED)
}
