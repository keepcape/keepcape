import { describe, expect, it } from 'vitest'
import { BlobByteSource } from '@foxycape/core/kernal/io/BlobByteSource'
import { BlobWriter, TextReader, ZipWriter, configure } from '@zip.js/zip.js'
import { sliceFileBytes } from '@foxycape/core/kernal'
import { EpubParser } from '@/mediaTypes/epub/fileParser/EpubParser'

configure({ useWebWorkers: false })

const containerXml = `<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`

const contentOpf = `<?xml version="1.0"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>Stream Title</dc:title>
    <dc:language>en</dc:language>
    <dc:identifier id="bookid">id-1</dc:identifier>
  </metadata>
  <manifest>
    <item id="chap" href="chap.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine>
    <itemref idref="chap"/>
  </spine>
</package>`

const chapterXhtml = `<?xml version="1.0"?>
<html xmlns="http://www.w3.org/1999/xhtml"><body><p>Hello chapter</p></body></html>`

const buildEpub = async () => {
  const blobWriter = new BlobWriter('application/epub+zip')
  const writer = new ZipWriter(blobWriter)
  await writer.add('mimetype', new TextReader('application/epub+zip'), { level: 0 })
  await writer.add('META-INF/container.xml', new TextReader(containerXml))
  await writer.add('OEBPS/content.opf', new TextReader(contentOpf))
  await writer.add('OEBPS/chap.xhtml', new TextReader(chapterXhtml), { level: 9 })
  await writer.add('OEBPS\\note.txt', new TextReader('backslash-note'), { level: 0 })
  await writer.close()
  return blobWriter.getData()
}

describe('EpubParser', () => {
  it('reads one zip entry from a byte source and stops after dispose', async () => {
    const blob = await buildEpub()
    const parser = new EpubParser(new BlobByteSource(blob))
    await parser.load()

    const chapter = await parser.getFileBytes('OEBPS/chap.xhtml')
    const chapterText = new TextDecoder().decode(chapter)
    expect(chapterText).toContain('Hello chapter')
    expect(chapter.byteLength).toBeLessThan(blob.size)
    expect(parser.getUncompressedSize('OEBPS/chap.xhtml')).toBe(new TextEncoder().encode(chapterXhtml).byteLength)
    expect(parser.getUncompressedSize('missing.txt')).toBe(0)
    expect(new TextDecoder().decode(await parser.getFileBytes('OEBPS/note.txt'))).toBe('backslash-note')
    expect((await parser.getFileBytes('missing.txt')).byteLength).toBe(0)

    const deflatedPrefix = await parser.getFileBytes('OEBPS/chap.xhtml', { endOffset: 8 })
    expect(new TextDecoder().decode(deflatedPrefix)).toBe(chapterText.slice(0, 8))
    expect(deflatedPrefix.byteLength).toBeLessThan(chapter.byteLength)
    const storedPrefix = await parser.getFileBytes('OEBPS/note.txt', { endOffset: 4 })
    expect(new TextDecoder().decode(storedPrefix)).toBe('back')
    expect(new TextDecoder().decode(sliceFileBytes(storedPrefix, { startOffset: 1, endOffset: 4 }))).toBe('ack')
    expect((await parser.getFileBytes('OEBPS/note.txt', { endOffset: 0 })).byteLength).toBe(0)
    expect(new TextDecoder().decode(await parser.getFileBytes('OEBPS/chap.xhtml'))).toBe(chapterText)
    expect(new TextDecoder().decode(await parser.getFileBytes('OEBPS/note.txt', { endOffset: 1000 }))).toBe('backslash-note')

    const metadata = await parser.getMetadata()
    expect(metadata?.title).toBe('Stream Title')
    expect(metadata?.size).toBe(blob.size)

    await parser.dispose()
    expect((await parser.getFileBytes('OEBPS/chap.xhtml')).byteLength).toBe(0)
  })
})