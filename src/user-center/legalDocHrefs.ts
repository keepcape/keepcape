const LEGAL_DOC_BASE = 'https://cdn.tiefeiying.com/keepcape/docs/legal'

export const resolveLegalDocLocale = (language: string) => {
  const code = language.trim().toLowerCase().replaceAll('_', '-')
  return code === 'zh-cn' || code === 'zh' || code.startsWith('zh-cn') ? 'zh' : 'en'
}

export const legalDocHrefs = (language: string) => {
  const locale = resolveLegalDocLocale(language)
  return {
    privacyPolicy: `${LEGAL_DOC_BASE}/privacy-${locale}.html`,
    termsOfService: `${LEGAL_DOC_BASE}/service-${locale}.html`,
    membershipAgreement: `${LEGAL_DOC_BASE}/membership-service-agreement-${locale}.html`,
    autoRenewal: `${LEGAL_DOC_BASE}/automatic-renewal-agreement-${locale}.html`,
  }
}
