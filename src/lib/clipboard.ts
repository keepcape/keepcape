import { TEXT_LOCATION_PATTERN } from '@/services/texts/textLocation'

const DEFAULT_STRIP_SELECTORS = ['.internal-text-location']
const CITE_LINK_PATTERN = /\[(\d+)\]\(cite:[^)]+\)/gi
const CITATION_REF_PATTERN = /\[(\d+(?:\s*[-–—－‑,，]\s*\d+)*)\]/g

export const collapseCopyPunctuation = (content: string) =>
  content
    .replace(/,+/g, ',')
    .replace(/,，/g, '，')
    .replace(/[。]\s*?[,，]/g, '。')
    .replace(/[.]\s*?[,，]/g, '.')

export const toCopyableMarkdown = (markdown: string) => {
  if (!markdown) {
    return ''
  }
  const stripped = markdown
    .replace(CITE_LINK_PATTERN, '')
    .replace(new RegExp(TEXT_LOCATION_PATTERN.source, 'g'), '')
    .replace(CITATION_REF_PATTERN, '')
  return collapseCopyPunctuation(stripped).replace(/[ \t]+\n/g, '\n').trim()
}

export const getElementPlainText = (
  root: HTMLElement,
  options?: { stripSelectors?: string[] },
) => {
  const clone = root.cloneNode(true) as HTMLElement
  const selectors = options?.stripSelectors ?? DEFAULT_STRIP_SELECTORS
  for (const selector of selectors) {
    for (const element of clone.querySelectorAll(selector)) {
      element.remove()
    }
  }
  return collapseCopyPunctuation(clone.innerText || clone.textContent || '')
}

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
