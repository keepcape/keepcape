import { EventNames } from '@foxycape/core/kernal'
import type { Mark } from '@/mark/Mark'
import type { IPdfRenderer } from '@foxycape/core/mediaTypes/pdf/renderer/IPdfRenderer'
import type { ITranslateStorage } from '@/storage/ITranslateStorage'
import { computePdfPositionMarkId } from '@/mark/positionMarkId'
import {
  buildTranslateMark,
  buildTranslateMarkFromMark,
  type TranslateMark,
} from '@/services/translator/TranslateMark'
import type { IAccount } from '@/account'
import {
  gotoPdfContentLocation,
  hydratePdfMarkLocation,
  playPdfContentRangeGotoAnimation,
  selectionToPdfContentRange,
} from '@/mediaTypes/pdf/marker/pdfMarkLocation'
import { BaseTranslateMarker } from '@/mediaTypes/translate/BaseTranslateMarker'
import { getSimpleId } from '@/mediaTypes/relatedId'

export class PdfTranslateMarker extends BaseTranslateMarker {
  constructor(
    private readonly renderer: IPdfRenderer,
    storage: ITranslateStorage,
    account: IAccount,
  ) {
    super(storage, account, renderer.owner.loggerFactory.getLogger('PdfTranslateMarker'))
  }

  protected resolveSimpleId = (): string => getSimpleId(this.renderer.owner)

  protected emitDataChange = (
    action: 'create' | 'update' | 'delete',
    items: TranslateMark[],
  ) => {
    this.renderer.owner.events.emit(EventNames.DataChange, {
      dataType: 'translate',
      action,
      items,
    })
  }

  describeSelection = async (
    range: Range | null,
    text: string,
    existingMark?: Mark,
  ): Promise<TranslateMark | undefined> => {
    await this.ensureReady()
    const source = text.trim()
    const simpleId = this.simpleId || this.resolveSimpleId()
    if (!simpleId) {
      return undefined
    }
    if (existingMark?.markId) {
      const fromMark = buildTranslateMarkFromMark(simpleId, source, existingMark)
      if (fromMark) {
        return this.resolveExistingOrCached(fromMark)
      }
    }
    if (range) {
      const contentRange = selectionToPdfContentRange(this.renderer, range)
      if (contentRange) {
        const pageNumber = contentRange.geometries[0]?.pageNumber
        const url = pageNumber != null ? String(pageNumber) : undefined
        const markId = computePdfPositionMarkId(simpleId, contentRange, source)
        const existing = this.cache.get(markId)
        const mark =
          existing ??
          buildTranslateMark({
            markId,
            simpleId,
            text: source,
            contentRange,
            url,
            pageNumber,
          })
        await hydratePdfMarkLocation(this.renderer, mark, range)
        return mark
      }
    }
    return undefined
  }

  goto = async (mark: TranslateMark): Promise<void> => {
    await gotoPdfContentLocation(this.renderer, mark)
    playPdfContentRangeGotoAnimation(this.renderer, mark)
  }
}
