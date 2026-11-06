import { describe, expect, it } from 'vitest'
import { parseDirectoryName } from '@/fileVisitor/getDirectoryName'

describe('parseDirectoryName', () => {
  it('reads a Windows path with a trailing backslash', () => {
    expect(parseDirectoryName('C:\\Books\\小说\\')).toBe('小说')
  })

  it('reads a Windows path without a trailing separator', () => {
    expect(parseDirectoryName('C:\\Books\\小说')).toBe('小说')
  })

  it('reads a Linux path with a trailing slash', () => {
    expect(parseDirectoryName('/home/user/Books/小说/')).toBe('小说')
  })

  it('reads a Linux path without a trailing separator', () => {
    expect(parseDirectoryName('/home/user/Books/小说')).toBe('小说')
  })

  it('keeps dots in the folder name', () => {
    expect(parseDirectoryName('/home/user/My.Books')).toBe('My.Books')
  })

  it('returns the whole string when there is no separator', () => {
    expect(parseDirectoryName('Books')).toBe('Books')
  })
})
