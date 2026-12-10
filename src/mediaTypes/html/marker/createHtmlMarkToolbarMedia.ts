import { getRange } from '@foxycape/core/kernal/html/selection'
import type { FlipMode } from '@foxycape/core/kernal/types'
import type { ToolbarPreferPosition } from '@foxycape/core/kernal/html/geometry'
import type { MarkStyleName } from '@/services/mark/types'
import {
  rendererHasVerticalLayout,
  resolveRendererFlipMode,
} from '@foxycape/core/mediaTypes/html/renderer/layout/applyLayoutClasses'
import type { IHtmlRenderer } from '@foxycape/core/mediaTypes/html/renderer/IHtmlRenderer'
import { pickMarkOverlayAtPoint, queryMarkOverlayElements } from '@/components/reader-chrome/mark/queryMarkOverlayElements'
import type { MarkToolbarMedia } from '@/components/reader-chrome/mark/types'
import { getHtmlSelectionText } from '../getHtmlSelectionText'
import { getTextOffsetForScope } from '../fulltext/ignoreTags'
import { hasFontProvider } from '../font/fontProviderChecker'
import { DEFAULT_HTML_MARK_COLORS } from './HtmlMarkConstants'

export const createHtmlMarkToolbarMedia = (
  getRenderer: () => IHtmlRenderer | undefined,
): MarkToolbarMedia => {
  const getContentRoots = () =>
    (getRenderer()?.getLoadedDocuments() ?? []).map((doc) => doc.getContentContainer())

  return {
    getHostDocument: () =>
      getRenderer()?.getRendererContainer()?.ownerDocument ?? null,

    getContentDocuments: () => {
      const docs: Document[] = []
      for (const root of getContentRoots()) {
        const ownerDocument = root?.ownerDocument
        if (ownerDocument && !docs.includes(ownerDocument)) {
          docs.push(ownerDocument)
        }
      }
      return docs
    },

    getActiveRange: () => {
      for (const root of getContentRoots()) {
        const ownerDocument = root?.ownerDocument
        if (!ownerDocument) {
          continue
        }
        const range = getRange(ownerDocument, false)
        if (range) {
          return range
        }
      }
      return null
    },

    getSelectionText: (range) => getHtmlSelectionText(range),

    isSelectionInContent: (range) => {
      try {
        return getContentRoots().some(
          (root) =>
            !!root &&
            (root.contains(range.commonAncestorContainer) ||
              root.contains(range.startContainer)),
        )
      } catch {
        return false
      }
    },

    getAnchor: ({ range, markId, clientX, clientY }) => {
      if (range) {
        return range
      }
      if (!markId) {
        return null
      }
      const els = queryMarkOverlayElements(getContentRoots(), markId)
      if (els.length === 0) {
        return null
      }
      return pickMarkOverlayAtPoint(els, clientX, clientY) ?? els
    },

    getFindMarkTarget: (event) => ({
      element: event.target as Element,
      offsetX: event.offsetX,
      offsetY: event.offsetY,
      clientX: event.clientX,
      clientY: event.clientY,
    }),

    getDefaultColor: (styleName: MarkStyleName) =>
      DEFAULT_HTML_MARK_COLORS[styleName] || DEFAULT_HTML_MARK_COLORS.mark_pen,

    textOffsetInScope: (root, node, offset, scope) =>
      getTextOffsetForScope(root, node, offset, scope),

    getReadingFont: async () => {
      const renderer = getRenderer()
      if (!hasFontProvider(renderer)) {
        return null
      }
      const font = await renderer.fontProvider.getCurrentFont()
      return {
        name: font.name,
        title: font.title,
        family: font.family,
        isDefault: font.isDefault,
      }
    },

    getPreferPosition: (): ToolbarPreferPosition => {
      const container = getRenderer()?.getRendererContainer()
      if (rendererHasVerticalLayout(container)) {
        return 'right'
      }
      return 'bottom'
    },

    getFlipMode: (): FlipMode | undefined => {
      const container = getRenderer()?.getRendererContainer()
      if (!container) {
        return undefined
      }
      return resolveRendererFlipMode(container)
    },
  }
}
