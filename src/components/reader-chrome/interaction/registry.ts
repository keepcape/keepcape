import type { Component } from 'vue'
import type { Reader } from '@foxycape/core/kernal'

export type ReaderInteraction = {
  supports: (reader: Reader) => boolean
  load: () => Promise<{ default: Component }>
}

const interactions: ReaderInteraction[] = []

export const registerReaderInteraction = (interaction: ReaderInteraction): void => {
  const index = interactions.findIndex((item) => item.supports === interaction.supports)
  if (index >= 0) {
    interactions.splice(index, 1, interaction)
    return
  }
  interactions.push(interaction)
}

export const resolveReaderInteraction = async (
  reader: Reader | null | undefined,
): Promise<Component | undefined> => {
  if (!reader) {
    return undefined
  }
  const match = interactions.find((item) => item.supports(reader))
  if (!match) {
    return undefined
  }
  const loaded = await match.load()
  return loaded.default
}
