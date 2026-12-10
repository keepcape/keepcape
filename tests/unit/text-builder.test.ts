import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { IFileParser, ITextDocument } from '@foxycape/core/kernal'
import type { IFileVisitor } from '@/fileVisitor'
import { FlowTextBuilder } from '@/mediaTypes/html/text/FlowTextBuilder'
import { registerFlowTextBuilder } from '@/mediaTypes/html/text/registerFlowTextBuilder'
import { PdfTextBuilder } from '@/mediaTypes/pdf/text/PdfTextBuilder'
import { registerPdfTextBuilder } from '@/mediaTypes/pdf/text/registerPdfTextBuilder'
import { BaseTextBuilder } from '@/services/texts/BaseTextBuilder'
import { getTextBuilder, resetTextBuilders } from '@/services/texts/getTextBuilder'
import { SpineTextsFileStore, toSpineTextsFilePath } from '@/services/texts/SpineTextsFileStore'

class TestTextBuilder extends BaseTextBuilder {
  getNavPointText = async () => ({ text: '' })
  getSingleNavPointText = async () => ({})
}

const createDocument = (url: string, text: string): ITextDocument => ({
  url,
  getPlaintext: async () => text,
  dispose: async () => undefined,
})

const createParser = (extension: string, documents: ITextDocument[]): IFileParser =>
  ({
    extension,
    getTextDocuments: async () => documents,
    getTextDocument: async (url: string) => documents.find((item) => item.url === url) ?? documents[0],
    getNav: async () => ({ navPoints: [] }),
    getSpineFiles: async () => documents.map((item) => ({ url: item.url })),
    getSpineFile: async (url: string) => ({ url }),
  }) as unknown as IFileParser

describe('getTextBuilder', () => {
  beforeEach(() => {
    resetTextBuilders()
    registerPdfTextBuilder()
    registerFlowTextBuilder()
  })

  it('selects PdfTextBuilder for pdf and FlowTextBuilder otherwise', async () => {
    const pdf = await getTextBuilder(createParser('pdf', []))
    const epub = await getTextBuilder(createParser('.epub', []))
    expect(pdf).toBeInstanceOf(PdfTextBuilder)
    expect(epub).toBeInstanceOf(FlowTextBuilder)
  })

  it('reuses the builder for the same fileParser', async () => {
    const parser = createParser('html', [])
    const first = await getTextBuilder(parser)
    const second = await getTextBuilder(parser)
    expect(first).toBe(second)
  })
})

describe('BaseTextBuilder spine text', () => {
  it('returns spine texts in file order', async () => {
    const builder = new TestTextBuilder(
      createParser('html', [createDocument('a', 'AAA'), createDocument('b', 'BBB')]),
    )
    const texts = await builder.getSpineTexts()
    expect(texts.map((item) => item.text)).toEqual(['AAA', 'BBB'])
    expect(texts[1].fileIndex).toBe(1)
  })

  it('slices partial spine text across files', async () => {
    const builder = new TestTextBuilder(
      createParser('html', [createDocument('a', 'ABCDEF'), createDocument('b', 'XYZ')]),
    )
    await expect(builder.getPartialSpineText(0, 2, 0, 5)).resolves.toBe('CDE')
    await expect(builder.getPartialSpineText(0, 4, 1, 2)).resolves.toBe('EFXY')
  })

  it('collects structural breaks from a formatted HTML document', async () => {
    const source = new DOMParser().parseFromString(
      '<html><body><p>A</p><p>B</p></body></html>',
      'text/html',
    )
    const builder = new FlowTextBuilder(
      createParser('html', [
        {
          url: 'a',
          getPlaintext: async () => source.body.textContent ?? '',
          getFormattedDocument: async () => source,
          dispose: async () => undefined,
        } as never,
      ]),
    )
    const texts = await builder.getSpineTexts()
    expect(texts[0].text).toBe('AB')
    expect(texts[0].breaks).toEqual([1])
  })

  it('reuses extracted spine texts in memory without writing', async () => {
    let plaintextCalls = 0
    const builder = new TestTextBuilder(
      createParser('html', [
        {
          url: 'a',
          getPlaintext: async () => {
            plaintextCalls += 1
            return 'AAA'
          },
          dispose: async () => undefined,
        },
      ]),
    )
    await builder.getSpineTexts()
    await builder.getSpineText('a')
    expect(plaintextCalls).toBe(1)
  })
})

const createHost = (shelfIds: string[] = []) => {
  const files = new Map<string, string>()
  const shelf = new Set(shelfIds)
  const fileVisitor = {
    supportFileSystem: () => true,
    saveFile: async (data: Blob, fileName: string) => {
      files.set(fileName, await data.text())
      return fileName
    },
    readFile: async (fileName: string) => {
      const text = files.get(fileName)
      if (text == null) {
        throw new Error('missing')
      }
      return new Blob([text], { type: 'application/json' })
    },
    deleteFile: async (fileName: string) => {
      files.delete(fileName)
    },
  }
  const store = new SpineTextsFileStore(fileVisitor as unknown as IFileVisitor, async (simpleId) => shelf.has(simpleId))
  return { files, shelf, fileVisitor, store }
}

/** Spine writes are fire-and-forget so extraction is not blocked on OPFS. */
const settleSpineCacheWrite = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 0)
  })

describe('spine text file cache', () => {
  afterEach(() => {
    resetTextBuilders()
  })

  it('writes OPFS only for books already on the shelf', async () => {
    const host = createHost(['shelf-book'])
    const shelfBuilder = new TestTextBuilder(createParser('html', [createDocument('a', 'Hello')]), host.store)
    await shelfBuilder.setSpineCacheKey('shelf-book')
    await shelfBuilder.getSpineTexts()
    await settleSpineCacheWrite()
    expect(host.files.has(toSpineTextsFilePath('shelf-book'))).toBe(true)

    const openBuilder = new TestTextBuilder(createParser('html', [createDocument('a', 'Opened')]), host.store)
    await openBuilder.setSpineCacheKey('open-only')
    await openBuilder.getSpineTexts()
    await settleSpineCacheWrite()
    expect(host.files.has(toSpineTextsFilePath('open-only'))).toBe(false)
  })

  it('loads unformatted text from OPFS for another builder', async () => {
    const host = createHost(['shelf-book'])
    const first = new TestTextBuilder(createParser('html', [createDocument('a', 'Raw  text')]), host.store)
    await first.setSpineCacheKey('shelf-book')
    await first.getSpineTexts()

    let plaintextCalls = 0
    const second = new TestTextBuilder(
      createParser('html', [
        {
          url: 'a',
          getPlaintext: async () => {
            plaintextCalls += 1
            return 'should not run'
          },
          dispose: async () => undefined,
        },
      ]),
      host.store,
    )
    await second.setSpineCacheKey('shelf-book')
    const texts = await second.getSpineTexts({ removeConsecutiveBlankLine: true })
    expect(texts[0].text).toBe('Raw  text')
    expect(plaintextCalls).toBe(0)
  })

  it('persists structural breaks in the OPFS cache', async () => {
    const host = createHost(['shelf-book'])
    const source = new DOMParser().parseFromString(
      '<html><body><p>A</p><p>B</p></body></html>',
      'text/html',
    )
    const first = new FlowTextBuilder(
      createParser('html', [
        {
          url: 'a',
          getPlaintext: async () => source.body.textContent ?? '',
          getFormattedDocument: async () => source,
          dispose: async () => undefined,
        } as never,
      ]),
      host.store,
    )
    await first.setSpineCacheKey('shelf-book')
    await first.getSpineTexts()

    const second = new TestTextBuilder(
      createParser('html', [
        {
          url: 'a',
          getPlaintext: async () => 'should not run',
          dispose: async () => undefined,
        },
      ]),
      host.store,
    )
    await second.setSpineCacheKey('shelf-book')
    const texts = await second.getSpineTexts()
    expect(texts[0].breaks).toEqual([1])
  })

  it('ignores leftover files after the book leaves the shelf', async () => {
    const host = createHost(['shelf-book'])
    const first = new TestTextBuilder(createParser('html', [createDocument('a', 'Cached')]), host.store)
    await first.setSpineCacheKey('shelf-book')
    await first.getSpineTexts()
    host.shelf.delete('shelf-book')

    let plaintextCalls = 0
    const second = new TestTextBuilder(
      createParser('html', [
        {
          url: 'a',
          getPlaintext: async () => {
            plaintextCalls += 1
            return 'Fresh'
          },
          dispose: async () => undefined,
        },
      ]),
      host.store,
    )
    await second.setSpineCacheKey('shelf-book')
    await expect(second.getSpineTexts()).resolves.toEqual([
      expect.objectContaining({ text: 'Fresh' }),
    ])
    expect(plaintextCalls).toBe(1)
  })

  it('applies simpleId later and persists already extracted texts', async () => {
    const host = createHost(['shelf-book'])
    registerFlowTextBuilder(host.store)
    const parser = createParser('html', [createDocument('a', 'Hello')])
    const builder = await getTextBuilder(parser)
    await builder.getSpineTexts()
    expect(host.files.size).toBe(0)

    await getTextBuilder(parser, { simpleId: 'shelf-book' })
    expect(host.files.has(toSpineTextsFilePath('shelf-book'))).toBe(true)
  })

  it('deletes the OPFS cache file', async () => {
    const host = createHost(['shelf-book'])
    const builder = new TestTextBuilder(createParser('html', [createDocument('a', 'Hello')]), host.store)
    await builder.setSpineCacheKey('shelf-book')
    await builder.getSpineTexts()
    await settleSpineCacheWrite()
    await host.store.delete('shelf-book')
    expect(host.files.has(toSpineTextsFilePath('shelf-book'))).toBe(false)
  })

  it('re-extracts when the cache file was deleted', async () => {
    const host = createHost(['shelf-book'])
    host.fileVisitor.readFile = async (fileName: string) => {
      const text = host.files.get(fileName)
      if (text == null) {
        throw {
          code: 'OS-PLUG-FILE-0008',
          message: `'stat' failed because file at 'file:///${fileName}' does not exist.`,
          errorMessage: `'stat' failed because file at 'file:///${fileName}' does not exist.`,
        }
      }
      return new Blob([text], { type: 'application/json' })
    }
    const first = new TestTextBuilder(createParser('html', [createDocument('a', 'Cached')]), host.store)
    await first.setSpineCacheKey('shelf-book')
    await first.getSpineTexts()
    await settleSpineCacheWrite()
    await host.store.delete('shelf-book')

    let plaintextCalls = 0
    const second = new TestTextBuilder(
      createParser('html', [
        {
          url: 'a',
          getPlaintext: async () => {
            plaintextCalls += 1
            return 'Fresh'
          },
          dispose: async () => undefined,
        },
      ]),
      host.store,
    )
    await second.setSpineCacheKey('shelf-book')
    await expect(second.getSpineTexts()).resolves.toEqual([expect.objectContaining({ text: 'Fresh' })])
    expect(plaintextCalls).toBe(1)
  })

  it('re-extracts when a missing cache file reads as an empty blob', async () => {
    const host = createHost(['shelf-book'])
    host.fileVisitor.readFile = async (fileName: string) => {
      const text = host.files.get(fileName)
      return new Blob([text ?? ''], { type: 'application/json' })
    }
    const first = new TestTextBuilder(createParser('html', [createDocument('a', 'Cached')]), host.store)
    await first.setSpineCacheKey('shelf-book')
    await first.getSpineTexts()
    await settleSpineCacheWrite()
    host.files.delete(toSpineTextsFilePath('shelf-book'))

    let plaintextCalls = 0
    const second = new TestTextBuilder(
      createParser('html', [
        {
          url: 'a',
          getPlaintext: async () => {
            plaintextCalls += 1
            return 'Fresh'
          },
          dispose: async () => undefined,
        },
      ]),
      host.store,
    )
    await second.setSpineCacheKey('shelf-book')
    await expect(second.getSpineTexts()).resolves.toEqual([expect.objectContaining({ text: 'Fresh' })])
    expect(plaintextCalls).toBe(1)
  })
})
