import { needsMetadataExtract } from './bibliographicMetadata'
import type { CoverExtractStatus, Resource } from './types'

export const COVER_EXTRACT_MAX_ERRORS = 3
export const COVER_IMAGE_SIZE = 250

export const needsCoverExtract = (
  resource: Pick<Resource, 'coverStatus' | 'coverErrorCount' | 'remoteCover'>,
) => {
  if (resource.remoteCover?.trim()) {
    return false
  }
  if (resource.coverStatus === 'done' || resource.coverStatus === 'failed') {
    return false
  }
  return (resource.coverErrorCount ?? 0) < COVER_EXTRACT_MAX_ERRORS
}

export const needsResourceExtract = (
  resource: Pick<Resource, 'coverStatus' | 'coverErrorCount' | 'author' | 'remoteCover'>,
) => needsCoverExtract(resource) || needsMetadataExtract(resource)

export const applyCoverExtractError = (errorCount = 0) => {
  const coverErrorCount = errorCount + 1
  const coverStatus: CoverExtractStatus =
    coverErrorCount >= COVER_EXTRACT_MAX_ERRORS ? 'failed' : 'pending'
  return { coverErrorCount, coverStatus }
}

const isDisplayableCoverSrc = (src: string) =>
  src.startsWith('data:') || src.startsWith('blob:') || src.startsWith('http://') || src.startsWith('https://')

export const displayCoverSrc = (cover: { cover?: string; customCover?: string } | undefined) => {
  const src = cover?.customCover || cover?.cover || ''
  return isDisplayableCoverSrc(src) ? src : ''
}

export const isExtractingCover = (
  resource: Pick<Resource, 'simpleId'>,
  extractingSimpleId: string,
) => Boolean(resource.simpleId) && resource.simpleId === extractingSimpleId
