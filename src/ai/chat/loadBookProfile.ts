import { ReaderHub } from '@foxycape/core/ReaderHub'
import { readerMatchesBookId } from '@/ai/bookIdentity'
import { formatAuthors, usableBookTitle } from '@/resource'
import type { Resource } from '@/resource'
import { clipUnstuckBlurb } from '@/fulltext-translate/unstuck/explainPassage'
import { lookupBookshelfResource, type BookshelfResourceLookup } from '@/reader/lookupBookshelfResource'
import type { UnanalyzedBookPrompt } from './buildChatSystemPrompt'
import type { ResourceRef } from './types'

const pickText = (...values: Array<string | undefined | null>) => {
  for (const value of values) {
    const text = value?.trim()
    if (text) {
      return text
    }
  }
  return ''
}

const clip = (value: string) => {
  const text = clipUnstuckBlurb(value)
  return text || undefined
}

export const loadBookProfile = async (
  resource: Pick<ResourceRef, 'simpleId' | 'title'>,
  lookup?: BookshelfResourceLookup,
): Promise<UnanalyzedBookPrompt> => {
  const simpleId = resource.simpleId.trim()
  let stored: Resource | undefined
  let fileTitle = ''
  let fileAuthor = ''
  let filePublisher = ''
  let fileIssueDate = ''
  let fileDescription = ''
  try {
    stored = await lookupBookshelfResource({
      simpleId: simpleId,
    }, lookup)
    const reader = ReaderHub.readers.find((item) => readerMatchesBookId(item, simpleId))
    const metadata = reader?.context?.metadata
    fileTitle = usableBookTitle(metadata?.title)
    fileAuthor = formatAuthors(metadata?.author)
    filePublisher = metadata?.publisher?.trim() ?? ''
    fileIssueDate = metadata?.issueDate?.trim() ?? ''
    fileDescription = metadata?.description?.trim() ?? ''
  } catch {
    stored = undefined
  }
  const ai = stored?.aiMetadata
  const title = pickText(stored?.title, fileTitle, resource.title, simpleId)
  const author = pickText(stored?.author, ai?.author, fileAuthor)
  const publisher = pickText(stored?.publisher, ai?.publisher, filePublisher)
  const issueDate = pickText(stored?.issueDate, ai?.issueDate, fileIssueDate)
  const abstract = pickText(stored?.abstract, ai?.abstract, fileDescription)
  const authorInfo = pickText(stored?.authorInfo, ai?.authorInfo)
  const backgroundInfo = pickText(stored?.backgroundInfo, ai?.backgroundInfo)
  return {
    title: title || undefined,
    author: author || undefined,
    publisher: publisher || undefined,
    issueDate: issueDate || undefined,
    abstract: abstract ? clip(abstract) : undefined,
    authorInfo: authorInfo ? clip(authorInfo) : undefined,
    backgroundInfo: backgroundInfo ? clip(backgroundInfo) : undefined,
  }
}
