import { describe, expect, it } from 'vitest'
import { collapseCopyPunctuation, getElementPlainText, toCopyableMarkdown } from '@/components/reader-chrome/ai/copyableContent'

describe('copyable content', () => {
  it('strips citation links, numeric refs, and in-text locations from markdown', () => {
    const markdown = [
      'Hello [1](cite:1), see also [2].',
      'Range [1866-1874] is gone too.',
      'List [445,401,494,542] is gone too.',
      'Location [f1-90-109] remains gone.',
      'More text。，',
    ].join('\n')
    expect(toCopyableMarkdown(markdown)).toBe(
      'Hello , see also .\nRange  is gone too.\nList  is gone too.\nLocation  remains gone.\nMore text。',
    )
  })

  it('collapses repeated punctuation', () => {
    expect(collapseCopyPunctuation('a,,,b，，c。, d., e')).toBe('a,b，，c。 d. e')
  })

  it('copies rendered text without citation chips', () => {
    const root = document.createElement('div')
    root.innerHTML = '<p>Hello <a class="internal-text-location">1</a> world。</p>'
    expect(getElementPlainText(root)).toBe('Hello  world。')
  })
})
