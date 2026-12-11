import { CITATION_REF_PATTERN } from '@/ai/chat/citations'
import { TEXT_LOCATION_PATTERN } from '@/services/texts/textLocation'

const DEFAULT_STRIP_SELECTORS = ['.internal-text-location']
const CITE_LINK_PATTERN = /\[(\d+)\]\(cite:[^)]+\)/gi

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
    .replace(new RegExp(CITATION_REF_PATTERN.source, 'g'), '')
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
