import { describe, expect, it } from 'vitest'
import { collectHtmlSpineBreaks, resolveFlowSpineBreaks } from '@/mediaTypes/html/text/htmlSpineBreaks'
import { createSpineTextResult } from '@/services/texts/ITextBuilder'
import { buildUtterancesFromSpine, splitFlowSpineText } from '@/services/tts/providers/text/buildUtterances'
import { buildNormalizedToRawMapping, findChunkInRawText } from '@/services/tts/providers/text/textPosition'

const parseBody = (html: string) =>
  new DOMParser().parseFromString(`<html><body>${html}</body></html>`, 'text/html').body

describe('splitFlowSpineText', () => {
  it('keeps two sentences inside one paragraph', () => {
    const body = parseBody('<p>句一。句二。</p>')
    const text = body.textContent ?? ''
    const segments = splitFlowSpineText(text, 0, collectHtmlSpineBreaks(body), {
      isStart: true,
      resolveBreaks: resolveFlowSpineBreaks,
    })
    expect(segments.map((item) => item.rawText)).toEqual(['句一。', '句二。'])
    expect(segments.map((item) => item.text.trim())).toEqual(['句一。', '句二。'])
    expect(segments[0].offset).toBe(0)
    expect(segments[1].offset).toBe('句一。'.length)
  })

  it('does not split a sentence on an in-tag newline and keeps raw offsets', () => {
    const body = parseBody('<p>Hello\nWorld。</p>')
    const text = body.textContent ?? ''
    const segments = splitFlowSpineText(text, 0, collectHtmlSpineBreaks(body), {
      isStart: true,
      resolveBreaks: resolveFlowSpineBreaks,
    })
    expect(segments).toHaveLength(1)
    expect(segments[0].rawText).toContain('\n')
    expect(segments[0].length).toBe(text.length)
    expect(segments[0].offset).toBe(0)
    expect(segments[0].text.includes('Hello\nWorld')).toBe(false)
  })

  it('splits at a block boundary', () => {
    const body = parseBody('<p>A</p><p>B</p>')
    const text = body.textContent ?? ''
    const segments = splitFlowSpineText(text, 0, collectHtmlSpineBreaks(body), {
      isStart: true,
      resolveBreaks: resolveFlowSpineBreaks,
    })
    expect(segments.map((item) => item.rawText)).toEqual(['A', 'B'])
    expect(segments[0].offset).toBe(0)
    expect(segments[1].offset).toBe(1)
  })
})

describe('buildUtterancesFromSpine flow', () => {
  it('uses structural breaks when preferStructuralBreaks is set', async () => {
    const body = parseBody('<p>A</p><p>B</p>')
    const text = body.textContent ?? ''
    const spine = createSpineTextResult('chap-1', text, 0, collectHtmlSpineBreaks(body))
    const utterances = await buildUtterancesFromSpine([spine], { url: 'chap-1', offset: 0 }, 'id-1', {
      isStart: true,
      preferStructuralBreaks: true,
      resolveBreaks: resolveFlowSpineBreaks,
    })
    expect(utterances).toHaveLength(2)
    expect(utterances[0].extra?.offset).toBe(0)
    expect(utterances[0].extra?.endOffset).toBe(1)
    expect(utterances[1].extra?.offset).toBe(1)
    expect(utterances[1].extra?.endOffset).toBe(2)
  })
})

describe('buildNormalizedToRawMapping newlines', () => {
  it('aligns an engine space with a raw newline', () => {
    const raw = 'Hello\nWorld'
    const mapping = buildNormalizedToRawMapping(raw)
    expect(mapping.normalized).toBe('Hello World')
    const range = findChunkInRawText(
      raw,
      [{ text: 'Hello World', offset: 0, duration: 1e7 }],
      0,
    )
    expect(range).toEqual({ rawStart: 0, rawEnd: raw.length })
    const word = findChunkInRawText(raw, [{ text: 'World', offset: 0, duration: 1e7 }], 0)
    expect(word).toEqual({ rawStart: 6, rawEnd: 11 })
  })

  it('still drops whitespace between CJK ideographs', () => {
    expect(buildNormalizedToRawMapping('你好\n世界').normalized).toBe('你好世界')
  })
})
