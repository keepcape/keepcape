import type { Reader } from '@foxycape/core/kernal'

export type CitationGoto<TCitation = unknown> = (
  reader: Reader,
  citation: TCitation,
  url?: string,
) => Promise<boolean>

export type CitationGotoHandler<TCitation = unknown> = {
  supports: (reader: Reader) => boolean
  goto: CitationGoto<TCitation>
}

const citationGotos: CitationGotoHandler[] = []

export const registerCitationGoto = <TCitation>(handler: CitationGotoHandler<TCitation>): void => {
  if (!citationGotos.includes(handler as CitationGotoHandler)) {
    citationGotos.push(handler as CitationGotoHandler)
  }
}

export const findCitationGoto = <TCitation>(
  reader: Reader,
): CitationGotoHandler<TCitation> | undefined =>
  citationGotos.find((handler) => handler.supports(reader)) as CitationGotoHandler<TCitation> | undefined

export const listCitationGotos = (): readonly CitationGotoHandler[] => citationGotos
