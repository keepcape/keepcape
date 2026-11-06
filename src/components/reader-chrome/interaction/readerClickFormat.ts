import type { IDocument, Reader } from '@foxycape/core/kernal'
import type { ReaderChromeState } from '../composables/useReaderChromeState'

export type ReaderClickFormat = {
  isPageFlipMode: () => boolean
  contentDocuments: () => Document[]
  pageNumber: (doc?: IDocument) => number | undefined
  allowMenuToggleWithoutDocument: boolean
  isContentContainerTarget: (target: EventTarget | null) => boolean
  onEdgeTap: () => void
  handleContentClick: (
    event: PointerEvent,
    doc: IDocument | undefined,
    chrome: ReaderChromeState,
    hideFloatMenus: () => void,
  ) => Promise<boolean>
  dispose: () => void
}

export const createEmptyClickFormat = (): ReaderClickFormat => ({
  isPageFlipMode: () => false,
  contentDocuments: () => [],
  pageNumber: () => undefined,
  allowMenuToggleWithoutDocument: true,
  isContentContainerTarget: () => false,
  onEdgeTap: () => {},
  handleContentClick: async () => false,
  dispose: () => {},
})

export const noopBindInput = (_reader: Reader) => () => {}
