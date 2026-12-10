import type { SpineTextResult } from './ITextBuilder'

export const SPINE_TEXTS_DIR = 'spine-texts'

export interface ISpineTextsFileStore {
  load: (simpleId: string | undefined, expectedUrls: string[]) => Promise<SpineTextResult[] | undefined>
  save: (simpleId: string | undefined, texts: SpineTextResult[]) => Promise<void>
  delete: (simpleId?: string) => Promise<void>
}
