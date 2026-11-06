import { describe, expect, it } from 'vitest'
import { rebaseIosContainerPath } from '../../src-capacitor/src/iosContainerPath'

const oldUuid = 'C220D351-0BE7-46BA-B35E-D16646C61A3F'
const currentUuid = 'DA18292E-D744-41FF-A98B-A2085E9F4318'
const device = 'B98CA5B1-EC70-4577-844A-08924E07FD87'

const simulatorRoot = (uuid: string) =>
  `file:///Users/jianchuan/Library/Developer/CoreSimulator/Devices/${device}/data/Containers/Data/Application/${uuid}`

const currentSimulatorPrefix = simulatorRoot(currentUuid)

describe('rebaseIosContainerPath', () => {
  it('replaces a stale simulator container UUID and keeps the Documents suffix', () => {
    const stored = `${simulatorRoot(oldUuid)}/Documents/Keepcape/cache/book.epub`
    expect(rebaseIosContainerPath(stored, `${currentSimulatorPrefix}/Documents/`)).toBe(
      `${simulatorRoot(currentUuid)}/Documents/Keepcape/cache/book.epub`,
    )
  })

  it('replaces a stale device container UUID', () => {
    const stored = `file:///var/mobile/Containers/Data/Application/${oldUuid}/Documents/Keepcape/cache/book.epub`
    const current = `file:///var/mobile/Containers/Data/Application/${currentUuid}`
    expect(rebaseIosContainerPath(stored, current)).toBe(
      `file:///var/mobile/Containers/Data/Application/${currentUuid}/Documents/Keepcape/cache/book.epub`,
    )
  })

  it('leaves a path that is already in the current container unchanged', () => {
    const stored = `${simulatorRoot(currentUuid)}/Library/Caches/uuid/book.epub`
    expect(rebaseIosContainerPath(stored, currentSimulatorPrefix)).toBe(stored)
  })

  it('leaves non-sandbox paths unchanged', () => {
    const android = 'file:///data/user/0/com.keepcape.reader/files/cache/book.epub'
    const content = 'content://com.android.providers.downloads.documents/document/msf:12'
    expect(rebaseIosContainerPath(android, currentSimulatorPrefix)).toBe(android)
    expect(rebaseIosContainerPath(content, currentSimulatorPrefix)).toBe(content)
    expect(rebaseIosContainerPath(android, '')).toBe(android)
  })
})
