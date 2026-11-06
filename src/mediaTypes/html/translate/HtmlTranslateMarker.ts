import { EventNames } from '@foxycape/core/kernal'
import type { Mark } from '@/mark/Mark'
import type { IHtmlRenderer } from '@foxycape/core/mediaTypes/html/renderer/IHtmlRenderer'
import type { ITranslateStorage } from '@/storage/ITranslateStorage'
import { computeHtmlPositionMarkId } from '@/mark/positionMarkId'
import {
  buildTranslateMark,
  buildTranslateMarkFromMark,
  type TranslateMark,
} from '@/services/translator/TranslateMark'
import type { IAccount } from '@/account'
import {
  describeHtmlSelectionRange,
  gotoHtmlContentLocation,
  htmlResourceId,
  hydrateHtmlMarkLocation,
  playHtmlContentRangeGotoAnimation,
} from '@/mediaTypes/html/marker/htmlMarkLocation'
import { BaseTranslateMarker } from '@/mediaTypes/translate/BaseTranslateMarker'
import { getSimpleId } from '@/mediaTypes/relatedId'

export class HtmlTranslateMarker extends BaseTranslateMarker {
  constructor(
    private readonly renderer: IHtmlRenderer,
    storage: ITranslateStorage,
    account: IAccount,
  ) {
    super(storage, account, renderer.owner.loggerFactory.getLogger('HtmlTranslateMarker'))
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
      const described = describeHtmlSelectionRange(this.renderer, range)
      if (described) {
        const { doc, contentRange } = described
        const markId = computeHtmlPositionMarkId(simpleId, doc.url, contentRange, source)
        const existing = this.cache.get(markId)
        const mark =
          existing ??
          buildTranslateMark({
            markId,
            simpleId,
            text: source,
            contentRange,
            url: doc.url,
          })
        await hydrateHtmlMarkLocation(this.renderer, mark, doc.url, range)
        return mark
      }
    }
    return undefined
  }

  goto = async (mark: TranslateMark): Promise<void> => {
    await gotoHtmlContentLocation(this.renderer, mark)
    playHtmlContentRangeGotoAnimation(this.renderer, mark)
  }
}
