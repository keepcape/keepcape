export const copyToClipboard = async (text: string, doc: Document = document): Promise<boolean> => {
  if (!text) {
    return false
  }
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const body = doc.body
    if (!body) {
      return false
    }
    const textarea = doc.createElement('textarea')
    textarea.value = text
    textarea.setAttribute('readonly', '')
    textarea.style.position = 'fixed'
    textarea.style.left = '-9999px'
    body.appendChild(textarea)
    textarea.focus({ preventScroll: true })
    textarea.select()
    try {
      try {
        await navigator.clipboard.writeText(text)
        return true
      } catch {
        return doc.execCommand('copy')
      }
    } finally {
      textarea.remove()
    }
  }
}
