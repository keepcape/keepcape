import { describe, expect, it } from 'vitest'
import { resourceLocalKey } from '@/cloud/resourceSyncKey'
import { isProvisionalSimpleId, provisionalSimpleId } from '@/bookshelf/provisionalSimpleId'

describe('provisional simpleId', () => {
  it('builds a source prefix that is not a content hash', () => {
    expect(provisionalSimpleId('baidu', '123')).toBe('baidu:123')
    expect(provisionalSimpleId('opds', ' https://books.example/a ')).toBe('opds:https://books.example/a')
    expect(isProvisionalSimpleId('baidu:123')).toBe(true)
    expect(isProvisionalSimpleId('dropbox:id:abc')).toBe(true)
    expect(isProvisionalSimpleId('googledrive:file-1')).toBe(true)
    expect(isProvisionalSimpleId('onedrive:item')).toBe(true)
    expect(isProvisionalSimpleId('opds:https://example.com/book.epub')).toBe(true)
  })

  it('leaves content hashes alone', () => {
    expect(isProvisionalSimpleId('f5007bd32bd93946190f159c77f2f615')).toBe(false)
    expect(isProvisionalSimpleId('baidu:')).toBe(false)
    expect(isProvisionalSimpleId('')).toBe(false)
    expect(resourceLocalKey({ simpleId: 'baidu:123' })).toBeUndefined()
    expect(resourceLocalKey({ simpleId: 'f5007bd32bd93946190f159c77f2f615' })).toBe(
      'f5007bd32bd93946190f159c77f2f615',
    )
  })
})
