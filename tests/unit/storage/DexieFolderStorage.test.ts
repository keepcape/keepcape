import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { WebStorage } from '@/storage/WebStorage'

let dbSeq = 0

const USER_A = 'user-a'
const USER_B = 'user-b'
const GUEST = ''

describe('DexieFolderStorage', () => {
  const opened: WebStorage[] = []

  const create = () => {
    dbSeq += 1
    const instance = new WebStorage({ dbName: `folder-storage-test-${dbSeq}` })
    opened.push(instance)
    return instance
  }

  afterEach(async () => {
    const instances = opened.splice(0)
    await Promise.all(instances.map(async (instance) => {
      try {
        await instance.dropDb()
      } catch {
        // ignore
      }
      try {
        await instance.dispose()
      } catch {
        // ignore
      }
    }))
  })

  it('round-trips a root folder', async () => {
    const { folder } = create()
    const saved = await folder.add(USER_A, { parentId: null, name: '考研', sortOrder: 0 })
    expect(saved.id).toBeTruthy()
    expect(saved.parentId).toBeNull()
    await expect(folder.get(USER_A, saved.id)).resolves.toMatchObject({
      id: saved.id,
      ownerId: USER_A,
      name: '考研',
      parentId: null,
    })
  })

  it('lists folders for the owner and children of a parent', async () => {
    const { folder } = create()
    const root = await folder.add(USER_A, { parentId: null, name: 'Root', sortOrder: 0 })
    await folder.add(USER_A, { parentId: root.id, name: 'Child', sortOrder: 1 })
    await folder.add(USER_B, { parentId: null, name: 'Other', sortOrder: 0 })
    const items = await folder.list(USER_A)
    expect(items.map((item) => item.name)).toEqual(['Root', 'Child'])
    const children = await folder.listByParent(USER_A, root.id)
    expect(children.map((item) => item.name)).toEqual(['Child'])
    const roots = await folder.listByParent(USER_A, null)
    expect(roots.map((item) => item.name)).toEqual(['Root'])
  })

  it('renames and deletes a folder', async () => {
    const { folder } = create()
    const saved = await folder.add(USER_A, { parentId: null, name: 'Old', sortOrder: 0 })
    await folder.update(USER_A, { ...saved, name: 'New' })
    await expect(folder.get(USER_A, saved.id)).resolves.toMatchObject({ name: 'New' })
    await folder.delete(USER_A, saved.id)
    await expect(folder.get(USER_A, saved.id)).resolves.toBeUndefined()
    await expect(folder.list(USER_A)).resolves.toEqual([])
  })

  it('lets a signed-in owner read guest folders', async () => {
    const { folder } = create()
    const saved = await folder.add(GUEST, { parentId: null, name: 'Guest', sortOrder: 0 })
    await expect(folder.get(USER_A, saved.id)).resolves.toMatchObject({
      ownerId: GUEST,
      name: 'Guest',
    })
  })

  it('persists resource folderId on the v4 resources index', async () => {
    const { folder, resource } = create()
    const savedFolder = await folder.add(USER_A, { parentId: null, name: 'Shelf', sortOrder: 0 })
    const saved = await resource.add(USER_A, {
      simpleId: 'book-1',
      from: 'local',
      fileName: 'book.epub',
      folderId: savedFolder.id,
    })
    await expect(resource.get(USER_A, saved.id!)).resolves.toMatchObject({
      folderId: savedFolder.id,
    })
    await resource.update(USER_A, { ...saved, folderId: undefined })
    const reloaded = await resource.get(USER_A, saved.id!)
    expect(reloaded?.folderId).toBeUndefined()
  })
})
