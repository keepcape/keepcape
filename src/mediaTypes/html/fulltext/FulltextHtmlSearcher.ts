import type { IHtmlDocument } from '@foxycape/core/mediaTypes/html/renderer/IHtmlDocument'
import type { IHtmlRenderer } from '@foxycape/core/mediaTypes/html/renderer/IHtmlRenderer'
import type { IKVStorage } from '@/storage/IKVStorage'
import { HtmlSearcher } from '@/mediaTypes/html/search/HtmlSearcher'
import type { IGlobalWorker } from '@/workers/IGlobalWorker'
import { charOffsetsToRangeForScope, getTextForScope } from './ignoreTags'
import { getFulltextTextScopeFromContext, type FulltextCompatContext } from '@/fulltext-translate/compat/types'

export class FulltextHtmlSearcher extends HtmlSearcher {
  constructor(
    renderer: IHtmlRenderer,
    worker: IGlobalWorker,
    storage: IKVStorage,
    private readonly fulltext: FulltextCompatContext,
  ) {
    super(renderer, worker, storage)
  }

  private scope = () => getFulltextTextScopeFromContext(this.fulltext)

  protected override getSearchSourceText = async (doc: IHtmlDocument) => {
    if (doc.getLoadStatus() === 'success') {
      const live = doc.getContentContainer()
      if (live) {
        return getTextForScope(live, this.scope())
      }
    }
    const body = await doc.getVirtualContentContainer(true)
    return getTextForScope(body, this.scope())
  }

  protected override getLiveText = (root: Element) => getTextForScope(root, this.scope())

  protected override offsetsToRange = (root: Element, start: number, length: number) =>
    charOffsetsToRangeForScope(root, start, length, this.scope())
}
