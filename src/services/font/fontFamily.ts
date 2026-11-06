export const unwrapFontFamily = (family: string) => {
  let value = family
  if (value.startsWith("'") || value.startsWith('"')) {
    value = value.substring(1)
  }
  if (value.endsWith("'") || value.endsWith('"')) {
    value = value.substring(0, value.length - 1)
  }
  return value
}

export const formatFontFamily = (fontFamily: string) => {
  if (fontFamily && fontFamily.indexOf(',') < 0) {
    if (!(fontFamily.startsWith("'") || fontFamily.startsWith('"'))) {
      return `'${fontFamily}'`
    }
  }
  return fontFamily
}
