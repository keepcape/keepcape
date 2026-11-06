import type { Metadata } from '@foxycape/core/kernal'
import { isUriLikeBookTitle } from '@foxycape/core/kernal/pipelines/metadata'
import type { Resource } from './types'
import { omitEmpty } from '@/lib/stringFormatter'

export const formatAuthors = (authors?: string[]) => {
  if (!authors?.length) {
    return ''
  }
  return authors.map((item) => item.trim()).filter(Boolean).join('、')
}

export const usableBookTitle = (value?: string) => {
  const text = omitEmpty(value)
  return text && !isUriLikeBookTitle(text) ? text : ''
}

export const bibliographicFromMetadata = (
  metadata?: Pick<Metadata, 'title' | 'author' | 'publisher' | 'issueDate'> | null,
): Pick<Resource, 'title' | 'author' | 'publisher' | 'issueDate'> => {
  const patch: Pick<Resource, 'title' | 'author' | 'publisher' | 'issueDate'> = {
    author: formatAuthors(metadata?.author),
  }
  const title = usableBookTitle(metadata?.title)
  if (title) {
    patch.title = title
  }
  const publisher = omitEmpty(metadata?.publisher)
  if (publisher) {
    patch.publisher = publisher
  }
  const issueDate = omitEmpty(metadata?.issueDate)
  if (issueDate) {
    patch.issueDate = issueDate
  }
  return patch
}

/** Missing `author` means bibliographic fields have not been extracted yet. */
export const needsMetadataExtract = (resource: Pick<Resource, 'author'>) =>
  resource.author === undefined
