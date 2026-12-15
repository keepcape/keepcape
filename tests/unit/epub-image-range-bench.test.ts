import { describe, expect, it } from 'vitest'
import { BlobByteSource } from '@foxycape/core/kernal/io/BlobByteSource'
import { BlobWriter, TextReader, Uint8ArrayReader, ZipWriter, configure } from '@zip.js/zip.js'
import { EpubParser } from '@/mediaTypes/epub/fileParser/EpubParser'

configure({ useWebWorkers: false })

const HEADER_BYTES = 64 * 1024
const IMAGE_BYTES = 8 * 1024 * 1024
const ROUNDS = 5

const containerXml = `<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`

const contentOpf = `<?xml version="1.0"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>Image Range</dc:title>
    <dc:language>en</dc:language>
    <dc:identifier id="bookid">image-range</dc:identifier>
  </metadata>
  <manifest>
    <item id="chap" href="chap.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine>
    <itemref idref="chap"/>
  </spine>
</package>`

/** Incompressible bytes with a JPEG start marker, similar to a stored illustration. */
const makeImageBytes = (length: number) => {
  const bytes = new Uint8Array(length)
  let state = 0x12345678
  for (let i = 0; i < length; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    bytes[i] = state >>> 24
  }
  bytes[0] = 0xff
  bytes[1] = 0xd8
  bytes[2] = 0xff
  return bytes
}

const buildEpub = async (image: Uint8Array) => {
  const blobWriter = new BlobWriter('application/epub+zip')
  const writer = new ZipWriter(blobWriter)
  await writer.add('mimetype', new TextReader('application/epub+zip'), { level: 0 })
  await writer.add('META-INF/container.xml', new TextReader(containerXml))
  await writer.add('OEBPS/content.opf', new TextReader(contentOpf))
  await writer.add('OEBPS/chap.xhtml', new TextReader('<html xmlns="http://www.w3.org/1999/xhtml"><body/></html>'))
  await writer.add('OEBPS/images/stored.jpg', new Uint8ArrayReader(image), { level: 0 })
  await writer.add('OEBPS/images/deflated.jpg', new Uint8ArrayReader(image), { level: 6 })
  await writer.close()
  return blobWriter.getData()
}

const median = (samples: number[]) => {
  const sorted = [...samples].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid]
}

const formatMs = (value: number) => `${value.toFixed(2)}ms`

/**
 * Read the same entry ROUNDS times and return each elapsed time.
 * The first call of each kind is a warmup and is not included.
 */
const measure = async (read: () => Promise<Uint8Array>) => {
  await read()
  const samples: number[] = []
  for (let round = 0; round < ROUNDS; round++) {
    const started = performance.now()
    const bytes = await read()
    samples.push(performance.now() - started)
    if (bytes.byteLength === 0) {
      throw new Error('entry read returned no bytes')
    }
  }
  return samples
}

describe('EpubParser image range', () => {
  it('compares a full image entry with its first 64KB', async () => {
    const image = makeImageBytes(IMAGE_BYTES)
    const blob = await buildEpub(image)
    const parser = new EpubParser(new BlobByteSource(blob))
    await parser.load()

    const cases = [
      { label: 'stored JPEG (no zip compression)', path: 'OEBPS/images/stored.jpg' },
      { label: 'deflated JPEG (zip level 6)', path: 'OEBPS/images/deflated.jpg' },
    ]

    try {
      for (const item of cases) {
        const full = await parser.getFileBytes(item.path)
        const prefix = await parser.getFileBytes(item.path, { startOffset: 0, endOffset: HEADER_BYTES })
        expect(full.byteLength).toBe(IMAGE_BYTES)
        expect(prefix.byteLength).toBe(HEADER_BYTES)
        expect(prefix).toEqual(full.subarray(0, HEADER_BYTES))

        const fullSamples = await measure(() => parser.getFileBytes(item.path))
        const prefixSamples = await measure(() =>
          parser.getFileBytes(item.path, { startOffset: 0, endOffset: HEADER_BYTES }),
        )
        const fullMedian = median(fullSamples)
        const prefixMedian = median(prefixSamples)
        const faster = prefixMedian < fullMedian ? '64KB range' : 'full entry'
        const ratio = prefixMedian === 0 ? Number.POSITIVE_INFINITY : fullMedian / prefixMedian

        console.info(
          [
            item.label,
            `uncompressed ${(IMAGE_BYTES / (1024 * 1024)).toFixed(0)}MB, ${ROUNDS} rounds, zip worker off`,
            `full entry  median ${formatMs(fullMedian)}  samples ${fullSamples.map(formatMs).join(', ')}`,
            `first 64KB  median ${formatMs(prefixMedian)}  samples ${prefixSamples.map(formatMs).join(', ')}`,
            `${faster} is faster (${ratio.toFixed(2)}x full/prefix)`,
          ].join('\n'),
        )

        expect(prefixMedian).toBeLessThan(fullMedian)
      }
    } finally {
      await parser.dispose()
    }
  }, 60_000)
})
