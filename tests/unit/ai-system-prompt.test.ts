import { describe, expect, it } from 'vitest'
import { buildChatSystemPrompt } from '@/ai/chat/buildChatSystemPrompt'

describe('buildChatSystemPrompt', () => {
  it('requires tools first and only copying current-turn [n] refs', () => {
    const prompt = buildChatSystemPrompt({
      documents: [{ simpleId: 'book-a', title: 'Guide' }],
      language: 'zh-Hans',
      hasSelectionFocus: true,
      hasBookTools: true,
    })
    expect(prompt).toContain('Book First, Tool First')
    expect(prompt).toContain('MUST first call tools')
    expect(prompt).toContain('Selected passage is what to explain')
    expect(prompt).toContain('including later chapters')
    expect(prompt).toContain('Stop at the first match')
    expect(prompt).toContain('Do not answer with a dictionary entry')
    expect(prompt).toContain('get_related_segment_summaries')
    expect(prompt).toContain('unnumbered summaries')
    expect(prompt).toContain('Never default to [1]')
    expect(prompt).toContain('do not invent, merge, or rewrite numbers')
    expect(prompt).toContain('use `zh-Hans`')
    expect(prompt).not.toContain('Answer from excerpts')
    expect(prompt).not.toContain('Attached Image')
  })

  it('does not re-explain the passage on a learn-more turn', () => {
    const prompt = buildChatSystemPrompt({
      documents: [{ simpleId: 'book-a', title: 'Guide' }],
      hasSelectionFocus: true,
      hasBookTools: true,
      deeperKind: 'explain',
    })
    expect(prompt).toContain('Do not explain the passage again')
    expect(prompt).toContain('Evidence for this next layer')
    expect(prompt).not.toContain('Selected passage is what to explain')
    expect(prompt).not.toContain('MUST first call tools')

    const lookup = buildChatSystemPrompt({
      documents: [{ simpleId: 'book-a', title: 'Guide' }],
      hasSelectionFocus: true,
      hasBookTools: true,
      deeperKind: 'lookup',
    })
    expect(lookup).toContain('Do not define it again')
    expect(lookup).toContain('another use in the book, including later chapters')
    expect(lookup).toContain('do not invent citation numbers')
    expect(lookup).not.toContain('easily confused')
    expect(lookup).not.toContain('Selected passage is what to explain')
    expect(lookup).not.toContain('MUST first call tools')
  })

  it('uses bibliographic background when the book was not analyzed', () => {
    const prompt = buildChatSystemPrompt({
      unanalyzedBooks: [
        {
          title: 'Guide',
          author: 'Ada',
          abstract: 'A short guide.',
        },
      ],
    })
    expect(prompt).toContain('Guide')
    expect(prompt).toContain('Ada')
    expect(prompt).toContain('A short guide.')
    expect(prompt).not.toContain('MUST first call tools')
  })

  it('asks to describe an attached image before saying it is off-book', () => {
    const prompt = buildChatSystemPrompt({
      documents: [{ simpleId: 'book-a', title: 'Guide' }],
      hasBookTools: true,
      hasCurrentImages: true,
    })
    expect(prompt).toContain('Attached Image')
    expect(prompt).toContain('First describe what the image shows')
    expect(prompt).toContain('Never reply with only "The book does not mention this."')
    expect(prompt).toContain('If the image is unrelated to the book, say so after the description')
  })

  it('tells the model to use hidden surroundings to place a book image', () => {
    const prompt = buildChatSystemPrompt({
      documents: [{ simpleId: 'book-a', title: 'Guide' }],
      hasBookTools: true,
      hasCurrentImages: true,
      hasImageContext: true,
    })
    expect(prompt).toContain('Book image context')
    expect(prompt).toContain('First describe the image, then use that surrounding text')
    expect(prompt).toContain('still search with tools')
  })
})
