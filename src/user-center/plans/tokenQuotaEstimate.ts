const EXPLAIN_TOKENS = 2500
const LOOKUP_TOKENS = 2000
const SELECTION_TOKENS = 4000
const QA_TOKENS = 20000
const TRANSLATE_TOKENS_PER_1000_CHARS = 10000

export type TokenQuotaEstimate = {
  explain: number
  lookup: number
  selection: number
  qa: number
  characters: number
}

const usableTokens = (tokens: number) => {
  if (!Number.isFinite(tokens) || tokens <= 0) {
    return 0
  }
  return Math.floor(tokens)
}

const times = (tokens: number, perCall: number) => Math.floor(usableTokens(tokens) / perCall)

export const estimateTokenQuota = (tokens: number): TokenQuotaEstimate => ({
  explain: times(tokens, EXPLAIN_TOKENS),
  lookup: times(tokens, LOOKUP_TOKENS),
  selection: times(tokens, SELECTION_TOKENS),
  qa: times(tokens, QA_TOKENS),
  characters: times(tokens, TRANSLATE_TOKENS_PER_1000_CHARS) * 1000,
})

export const formatQuotaCount = (count: number, language: string) => {
  const value = usableTokens(count)
  const lang = language.toLowerCase()
  if (!lang.startsWith('zh')) {
    return value.toLocaleString('en-US')
  }
  if (value < 10_000) {
    return String(value)
  }
  const wan = Math.round((value / 10_000) * 10) / 10
  const text = Number.isInteger(wan) ? String(wan) : wan.toFixed(1)
  const unit = lang.startsWith('zh-tw') || lang.includes('hant') ? '萬' : '万'
  return `${text}${unit}`
}
