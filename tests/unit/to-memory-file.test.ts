import { afterEach, describe, expect, it, vi } from 'vitest'
import { toMemoryFile } from '@/bookshelf/toMemoryFile'
import { setHostContext } from '@/hostContext'

describe('toMemoryFile', () => {
  afterEach(() => {
    setHostContext(undefined as never)
  })

  it('returns a File as-is', async () => {
    const file = new File(['epub-bytes'], 'a.epub')
    await expect(toMemoryFile(file)).resolves.toBe(file)
  })

  it('reads a native URI into an in-memory File without saving', async () => {
    const saveFile = vi.fn()
    const readFile = vi.fn(async () => new Blob(['epub-bytes']))
    setHostContext({
      fileVisitor: {
        readFile,
        saveFile,
        getFileName: async () => '《冲突（第2版）》.epub',
      },
    } as never)

    const file = await toMemoryFile('content://media/external/file/12')
    expect(saveFile).not.toHaveBeenCalled()
    expect(file).toBeInstanceOf(File)
    expect(file?.name).toBe('《冲突（第2版）》.epub')
    await expect(file?.text()).resolves.toBe('epub-bytes')
  })

  it('returns undefined when the source is empty', async () => {
    setHostContext({
      fileVisitor: {
        readFile: async () => new Blob(),
        getFileName: async () => 'a.epub',
      },
    } as never)
    await expect(toMemoryFile('content://media/external/file/12')).resolves.toBeUndefined()
  })
})
