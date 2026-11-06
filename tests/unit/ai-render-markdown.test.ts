import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { prepareMarkdown } from '@/ai/chat/renderMarkdown'
import MarkdownContent from '@/components/reader-chrome/ai/MarkdownContent.vue'

describe('prepareMarkdown', () => {
  it('turns numeric refs into cite links', () => {
    const source = prepareMarkdown('**bold** and [1]')
    expect(source).toContain('[1](cite:1)')
    expect(source).toContain('**bold**')
  })

  it('skips cite rewriting when rendering reasoning text', () => {
    const source = prepareMarkdown('| a | b |\n| - | - |\n| 1 | 2 |', { isReasoning: true })
    expect(source).not.toContain('cite:')
    expect(source).toContain('| a | b |')
  })

  it('converts LaTeX bracket delimiters to dollar signs', () => {
    const source = prepareMarkdown('See \\[E=mc^2\\] and \\(a+b\\)')
    expect(source).toContain('$$E=mc^2$$')
    expect(source).toContain('$a+b$')
  })
})

describe('MarkdownContent', () => {
  it('renders cite links with the internal location class', async () => {
    const wrapper = mount(MarkdownContent, {
      props: { content: 'See [1]' },
    })
    await wrapper.vm.$nextTick()
    const link = wrapper.find('a.internal-text-location')
    expect(link.exists()).toBe(true)
    expect(link.attributes('href')).toBe('cite:1')
  })

  it('shows per-message numbers and emits the real citation id on click', async () => {
    const wrapper = mount(MarkdownContent, {
      props: { content: 'See [12] then [15] and [12] again' },
    })
    await wrapper.vm.$nextTick()
    const links = wrapper.findAll('a.internal-text-location')
    expect(links.map((item) => [item.text().trim(), item.attributes('href')])).toEqual([
      ['1', 'cite:12'],
      ['2', 'cite:15'],
      ['1', 'cite:12'],
    ])
    await links[1].trigger('click')
    const firstCite = wrapper.emitted('cite')?.[0]
    expect(firstCite?.[0]).toBe('15')
    expect(firstCite?.[1]).toBeInstanceOf(HTMLElement)
  })

  it('splits hyphenated refs into two clickable numbers', async () => {
    const wrapper = mount(MarkdownContent, {
      props: { content: 'See [1866-1874]' },
    })
    await wrapper.vm.$nextTick()
    const links = wrapper.findAll('a.internal-text-location')
    expect(links.map((item) => [item.text().trim(), item.attributes('href')])).toEqual([
      ['1', 'cite:1866'],
      ['2', 'cite:1874'],
    ])
    await links[1].trigger('click')
    const firstCite = wrapper.emitted('cite')?.[0]
    expect(firstCite?.[0]).toBe('1874')
    expect(firstCite?.[1]).toBeInstanceOf(HTMLElement)
  })
})
