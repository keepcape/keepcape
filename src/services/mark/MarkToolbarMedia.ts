import type { IDocument } from '@foxycape/core/kernal'
import type { FlipMode } from '@foxycape/core/kernal/types'
import type { ToolbarPreferPosition } from '@foxycape/core/kernal/html/geometry'
import type { FindMarkTarget, MarkStyleName } from '@/services/mark/types'
import type { FulltextTextScope } from '@/fulltext-api/compat'

export type MarkReadingFont = {
  name: string
  title?: string
  family?: string
  isDefault?: boolean
}

export type MarkToolbarAnchor = Range | Element | Element[]

export type MarkToolbarMedia = {
  getHostDocument: () => Document | null
  getContentDocuments: () => Document[]
  getActiveRange: () => Range | null
  getSelectionText: (range: Range) => string
  isSelectionInContent: (range: Range) => boolean
  getAnchor: (ctx: {
    range?: Range | null
    markId?: string
    clientX?: number
    clientY?: number
  }) => MarkToolbarAnchor | null
  getFindMarkTarget: (event: MouseEvent, doc?: IDocument) => FindMarkTarget
  getDefaultColor: (styleName: MarkStyleName) => string
  textOffsetInScope?: (
    root: Element,
    node: Node,
    offset: number,
    scope: FulltextTextScope,
  ) => number
  getReadingFont?: () => Promise<MarkReadingFont | null>
  getPreferPosition?: () => ToolbarPreferPosition
  getFlipMode?: () => FlipMode | undefined
}
