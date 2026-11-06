import { afterEach, describe, expect, it } from 'vitest'
import { MTTAG } from '@foxycape/core/kernal'
import { HtmlTextTranslator } from '@/mediaTypes/html/fulltext/HtmlTextTranslator'
import { buildFulltextCacheKey } from '@/fulltext-translate/cache'
import { createDefaultFulltextPrefs } from '@/fulltext-translate/prefs'
import type { FulltextTranslatePrefs, TextTranslateResult } from '@/fulltext-translate/types'

class TestableTranslator extends HtmlTextTranslator {
  seedCache(docUrl: string, to: string, translatedText: string) {
    const result: TextTranslateResult = {
      simpleId: this.getSimpleId(),
      docUrl,
      to,
      segments: [{ key: '0', translatedText }],
    }
    const key = buildFulltextCacheKey(result.simpleId, docUrl, to, this.getTranslateOptions())
    this.translateCache.set(key, result)
  }
}

const createPrefs = (patch?: Partial<FulltextTranslatePrefs>): FulltextTranslatePrefs => ({
  ...createDefaultFulltextPrefs('zh-cn'),
  enabled: true,
  translationDisplayMode: 'only-translation',
  ...patch,
})

const createTranslator = (
  prefs: FulltextTranslatePrefs,
  fileParserOptions: { wrapFullTextNode?: boolean } = {},
) => {
  const reader = {
    context: { simpleId: 'book-1' },
    getRenderer: () => ({ styleProvider: {}, layout: {} }),
    getFileParser: () => ({ options: fileParserOptions }),
  }
  return new TestableTranslator(reader as never, () => prefs)
}

const createVirtualDoc = (html: string) => {
  const root = document.createElement('div')
  root.innerHTML = html
  document.body.appendChild(root)
  return {
    url: 'ch1.xhtml',
    root,
    asDocument: () => ({
      url: 'ch1.xhtml',
      getVirtualContentContainer: async () => root,
      getContentContainer: () => null,
    }),
    asLiveDocument: () => ({
      url: 'ch1.xhtml',
      getVirtualContentContainer: async () => root,
      getContentContainer: () => root,
    }),
  }
}

afterEach(() => {
  document.body.replaceChildren()
  document.getElementById('hide-source-text')?.remove()
})

describe('HtmlTextTranslator.preprocessDocument', () => {
  it('injects cached translation into the virtual document before iframe serialization', async () => {
    const prefs = createPrefs()
    const fileParserOptions = { wrapFullTextNode: false }
    const translator = createTranslator(prefs, fileParserOptions)
    translator.seedCache('ch1.xhtml', 'zh-cn', '你好，世界')
    const doc = createVirtualDoc('<p>Hello world</p>')

    await translator.preprocessDocument(doc.asDocument() as never)

    expect(fileParserOptions.wrapFullTextNode).toBe(true)
    expect(doc.root.getAttribute('data-fulltext-to')).toBe('zh-cn')
    expect(doc.root.querySelector(MTTAG)?.textContent).toBe('你好，世界')
    expect(document.getElementById('hide-source-text')).toBeTruthy()
  })

  it('skips live-document translate when preprocess already injected the same cache', async () => {
    const prefs = createPrefs()
    const translator = createTranslator(prefs)
    translator.seedCache('ch1.xhtml', 'zh-cn', '你好，世界')
    const doc = createVirtualDoc('<p>Hello world</p>')

    await translator.preprocessDocument(doc.asDocument() as never)
    const mtCountAfterPreprocess = doc.root.querySelectorAll(MTTAG).length

    await translator.translateDocument(doc.asLiveDocument() as never, 'zh-cn')

    expect(doc.root.querySelectorAll(MTTAG).length).toBe(mtCountAfterPreprocess)
    expect(doc.root.querySelectorAll(MTTAG)[0]?.textContent).toBe('你好，世界')
  })
})
