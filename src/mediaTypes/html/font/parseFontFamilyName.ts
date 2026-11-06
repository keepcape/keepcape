const SFNT_TRUE = 0x00010000
const SFNT_OTTO = 0x4f54544f
const TABLE_NAME = 0x6e616d65

const readU16 = (view: DataView, offset: number) => {
  if (offset + 2 > view.byteLength) {
    return undefined
  }
  return view.getUint16(offset)
}

const readU32 = (view: DataView, offset: number) => {
  if (offset + 4 > view.byteLength) {
    return undefined
  }
  return view.getUint32(offset)
}

const decodeName = (bytes: Uint8Array, platformId: number, encodingId: number) => {
  if (platformId === 3 || platformId === 0 || encodingId === 1 || encodingId === 10) {
    if (bytes.byteLength % 2 === 1) {
      return undefined
    }
    const codes: number[] = []
    for (let index = 0; index < bytes.byteLength; index += 2) {
      codes.push((bytes[index] << 8) | bytes[index + 1])
    }
    return String.fromCharCode(...codes).trim()
  }
  return String.fromCharCode(...bytes).trim()
}

const scoreRecord = (nameId: number, platformId: number) => {
  let score = 0
  if (nameId === 16) {
    score += 20
  } else if (nameId === 1) {
    score += 10
  } else {
    return -1
  }
  if (platformId === 3) {
    score += 2
  } else if (platformId === 0) {
    score += 1
  }
  return score
}

export const parseFontFamilyName = (buffer: ArrayBuffer): string | undefined => {
  if (buffer.byteLength < 12) {
    return undefined
  }
  const view = new DataView(buffer)
  const scaler = readU32(view, 0)
  if (scaler !== SFNT_TRUE && scaler !== SFNT_OTTO) {
    return undefined
  }
  const numTables = readU16(view, 4)
  if (!numTables) {
    return undefined
  }
  let nameOffset: number | undefined
  let nameLength: number | undefined
  for (let index = 0; index < numTables; index += 1) {
    const recordOffset = 12 + index * 16
    const tag = readU32(view, recordOffset)
    const offset = readU32(view, recordOffset + 8)
    const length = readU32(view, recordOffset + 12)
    if (tag === TABLE_NAME && offset !== undefined && length !== undefined) {
      nameOffset = offset
      nameLength = length
      break
    }
  }
  if (nameOffset === undefined || nameLength === undefined) {
    return undefined
  }
  if (nameOffset + nameLength > view.byteLength) {
    return undefined
  }
  const format = readU16(view, nameOffset)
  const count = readU16(view, nameOffset + 2)
  const stringOffset = readU16(view, nameOffset + 4)
  if (format === undefined || !count || stringOffset === undefined) {
    return undefined
  }
  let best = ''
  let bestScore = -1
  for (let index = 0; index < count; index += 1) {
    const recordOffset = nameOffset + 6 + index * 12
    const platformId = readU16(view, recordOffset)
    const encodingId = readU16(view, recordOffset + 2)
    const nameId = readU16(view, recordOffset + 6)
    const length = readU16(view, recordOffset + 8)
    const offset = readU16(view, recordOffset + 10)
    if (
      platformId === undefined ||
      encodingId === undefined ||
      nameId === undefined ||
      length === undefined ||
      offset === undefined
    ) {
      continue
    }
    const score = scoreRecord(nameId, platformId)
    if (score < 0 || score < bestScore) {
      continue
    }
    const start = nameOffset + stringOffset + offset
    const end = start + length
    if (end > view.byteLength) {
      continue
    }
    const decoded = decodeName(new Uint8Array(buffer, start, length), platformId, encodingId)
    if (!decoded) {
      continue
    }
    best = decoded
    bestScore = score
  }
  return best || undefined
}
