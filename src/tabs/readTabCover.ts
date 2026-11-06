import type { Reader } from '@foxycape/core/kernal'
import type { TabCover } from './types'

const COVER_SIZE = 200

export const readTabCover = async (reader: Reader | null | undefined): Promise<TabCover | undefined> => {
  try {
    const getFileParser = reader?.getFileParser
    if (typeof getFileParser !== 'function') {
      return undefined
    }
    const blob = await getFileParser.call(reader)?.getCover(COVER_SIZE, COVER_SIZE)
    if (!blob || blob.size === 0) {
      return undefined
    }
    return await blob.arrayBuffer()
  } catch {
    return undefined
  }
}
