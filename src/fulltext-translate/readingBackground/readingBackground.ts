import type { IOwner } from '@/identity/IOwner'
import type { Resource } from '@/resource'
import type { IStorage } from '@/storage/IStorage'
import type { ReadingBackground } from '@/storage/IReadingBackgroundStorage'

export const READING_BACKGROUND_MAX_ERRORS = 3
export const READING_SYNOPSIS_MAX_CHARS = 1_000
export const READING_BACKGROUND_MAX_CHARS = 1_500

export const clipReadingField = (value: string, max: number) => {
  const text = value.trim()
  if (text.length <= max) {
    return text
  }
  return text.slice(0, max)
}

export const hasReadingMetadata = (
  resource?: Pick<Resource, 'abstract' | 'backgroundInfo' | 'aiMetadata'> | null,
) => {
  const abstract = resource?.abstract?.trim() || resource?.aiMetadata?.abstract?.trim()
  const background = resource?.backgroundInfo?.trim() || resource?.aiMetadata?.backgroundInfo?.trim()
  return Boolean(abstract || background)
}

export const hasUsableReadingBackground = (row?: Pick<ReadingBackground, 'synopsis' | 'background'> | null) =>
  Boolean(row?.synopsis?.trim() || row?.background?.trim())

/** True when the sample has book text or at least one contents title. A section header alone does not count. */
export const hasReadingSampleContent = (text: string, tocTitles: readonly string[] = []) =>
  Boolean(text.trim() || tocTitles.some((title) => title.trim()))

export const readingOrientationFromResource = (
  resource?: Pick<Resource, 'abstract' | 'backgroundInfo' | 'aiMetadata'> | null,
) => ({
  abstract: resource?.abstract?.trim() || resource?.aiMetadata?.abstract?.trim() || '',
  backgroundInfo: resource?.backgroundInfo?.trim() || resource?.aiMetadata?.backgroundInfo?.trim() || '',
})

export const parseReadingBackgroundJson = (content: string): { synopsis: string; background: string } | null => {
  const trimmed = content.trim()
  if (!trimmed) {
    return null
  }
  let json = trimmed
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/)
  if (fenced?.[1]) {
    json = fenced[1].trim()
  }
  try {
    const parsed = JSON.parse(json) as { synopsis?: unknown; background?: unknown }
    const synopsis = typeof parsed.synopsis === 'string' ? parsed.synopsis.trim() : ''
    const background = typeof parsed.background === 'string' ? parsed.background.trim() : ''
    if (!synopsis && !background) {
      return null
    }
    return {
      synopsis: clipReadingField(synopsis, READING_SYNOPSIS_MAX_CHARS),
      background: clipReadingField(background, READING_BACKGROUND_MAX_CHARS),
    }
  } catch {
    return null
  }
}

export const formatReadingBackgroundBlock = (input: { abstract?: string; backgroundInfo?: string }) => {
  const abstract = input.abstract?.trim() ?? ''
  const background = input.backgroundInfo?.trim() ?? ''
  if (!abstract && !background) {
    return ''
  }
  const lines = ['Book background (orientation only). Do not add notes or spoil later plot.']
  if (abstract) {
    lines.push(`Synopsis: ${abstract}`)
  }
  if (background) {
    lines.push(`Background: ${background}`)
  }
  return lines.join('\n')
}

export type ReadingOrientationPorts = {
  storage: Pick<IStorage, 'resource' | 'readingBackground'>
  owner: IOwner
}

export const loadReadingOrientation = async (
  ports: ReadingOrientationPorts | undefined,
  simpleId?: string,
) => {
  const id = simpleId?.trim() ?? ''
  const empty = { abstract: '', backgroundInfo: '' }
  if (!id || !ports) {
    return empty
  }
  try {
    const { storage, owner } = ports
    const ownerId = await owner.getOwnerId()
    const resource = await storage.resource.getBySimpleId(ownerId, id)
    if (hasReadingMetadata(resource)) {
      return readingOrientationFromResource(resource)
    }
    const stored = await storage.readingBackground.get(ownerId, id)
    if (!hasUsableReadingBackground(stored)) {
      return empty
    }
    return {
      abstract: stored?.synopsis?.trim() ?? '',
      backgroundInfo: stored?.background?.trim() ?? '',
    }
  } catch {
    return empty
  }
}

export const formatStoredReadingBackground = async (
  ports: ReadingOrientationPorts | undefined,
  simpleId?: string,
) => formatReadingBackgroundBlock(await loadReadingOrientation(ports, simpleId))
