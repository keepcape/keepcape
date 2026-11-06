const MAX_SUBSET_CHARS = 1500

export const uniqueGlyphText = (text: string, maxLength = MAX_SUBSET_CHARS) => {
  if (!text) {
    return ''
  }
  const seen = new Set<string>()
  let result = ''
  for (const char of text) {
    if (/\s/u.test(char) || seen.has(char)) {
      continue
    }
    seen.add(char)
    result += char
    if (result.length >= maxLength) {
      break
    }
  }
  return result
}
