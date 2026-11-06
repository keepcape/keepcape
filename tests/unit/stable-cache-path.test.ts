import { describe, expect, it } from 'vitest'
import { nextCacheSegment, toStableCacheRelativePath } from '@/fileVisitor/stableCachePath'

const spineFile = 'spine-texts/d2affffcb7937b3903142b5300dd86c5.json'

describe('toStableCacheRelativePath', () => {
  it('keeps a spine text cache key stable, including the directory', () => {
    expect(toStableCacheRelativePath(spineFile)).toBe(spineFile)
  })

  it('sanitizes each segment and keeps the slash', () => {
    expect(toStableCacheRelativePath('spine-texts/my file?.json')).toBe('spine-texts/my_file_.json')
    expect(toStableCacheRelativePath('fonts/imported/Noto Sans.ttf')).toBe('fonts/imported/Noto_Sans.ttf')
  })

  it('rejects parent traversal and absolute paths', () => {
    expect(toStableCacheRelativePath('../etc/passwd')).toBeUndefined()
    expect(toStableCacheRelativePath('spine-texts/../../secret')).toBeUndefined()
    expect(toStableCacheRelativePath('/var/mobile/spine-texts/a.json')).toBeUndefined()
    expect(toStableCacheRelativePath('file:///spine-texts/a.json')).toBeUndefined()
    expect(toStableCacheRelativePath('content://downloads/a.json')).toBeUndefined()
    expect(toStableCacheRelativePath('')).toBeUndefined()
  })

  it('drops empty and dot segments', () => {
    expect(toStableCacheRelativePath('./spine-texts//a.json')).toBe('spine-texts/a.json')
  })
})

describe('nextCacheSegment', () => {
  const root = [
    { name: 'spine-texts', type: 'directory' as const },
    { name: 'other.json', type: 'file' as const },
  ]
  const files = [{ name: 'd2affffcb7937b3903142b5300dd86c5.json', type: 'file' as const, size: 12 }]

  it('returns the listed entry and does not throw when the name is missing', () => {
    expect(nextCacheSegment(root, 'spine-texts', false)?.name).toBe('spine-texts')
    expect(nextCacheSegment(files, 'd2affffcb7937b3903142b5300dd86c5.json', true)?.name).toBe(
      'd2affffcb7937b3903142b5300dd86c5.json',
    )
    expect(nextCacheSegment(files, 'missing.json', true)).toBeUndefined()
    expect(nextCacheSegment(undefined, 'spine-texts', false)).toBeUndefined()
    expect(nextCacheSegment(root, 'other.json', false)).toBeUndefined()
  })
})
