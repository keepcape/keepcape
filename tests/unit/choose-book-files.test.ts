import { afterEach, describe, expect, it, vi } from 'vitest'
import { setHostContext } from '@/hostContext'
import { chooseBookFiles, getBookFileName, readBookFile } from '@/bookshelf/chooseBookFiles'

const pickFile = () => {
  const input = document.body.querySelector('input[type="file"]') as HTMLInputElement | null
  expect(input).toBeTruthy()
  const file = new File(['PK\u0003\u0004'], 'firefox.epub', { type: 'application/epub+zip' })
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  input.dispatchEvent(new Event('change'))
  return file
}

describe('chooseBookFiles', () => {
  afterEach(() => {
    setHostContext(undefined as never)
    vi.restoreAllMocks()
  })

  it('uses the host file visitor when a host is available', async () => {
    const chooseFiles = vi.fn(async () => ['native.epub'])
    const saveFile = vi.fn()
    setHostContext({
      fileVisitor: { chooseFiles, saveFile },
    } as never)

    await expect(chooseBookFiles(true, { opfs: true })).resolves.toEqual(['native.epub'])
    expect(chooseFiles).toHaveBeenCalled()
    expect(saveFile).not.toHaveBeenCalled()
  })

  it('returns the File when opening without a host', async () => {
    const pending = chooseBookFiles(false)
    const file = pickFile()
    const handles = await pending
    expect(handles).toEqual([file])
    expect(await getBookFileName(handles[0])).toBe('firefox.epub')
    expect(await (await readBookFile(handles[0])).text()).toBe('PK\u0003\u0004')
  })

  it('returns empty when the host visitor fails', async () => {
    const chooseFiles = vi.fn(async () => {
      throw new Error('dialog cancelled')
    })
    setHostContext({
      fileVisitor: { chooseFiles },
    } as never)

    await expect(chooseBookFiles(true)).resolves.toEqual([])
  })
})
