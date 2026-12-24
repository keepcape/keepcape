import type { Reader } from '@foxycape/core/kernal'

export const getSimpleId = (reader: Reader) => reader.context?.id ?? ''
