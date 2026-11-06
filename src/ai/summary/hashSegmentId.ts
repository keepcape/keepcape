import type { ICrypto } from '@foxycape/core/kernal/crypto/ICrypto'

export const SEGMENT_ID_HASH = 'SHA-1' as const

/**
 * Book-scoped segment identity: SHA-1(simpleId + SHA-1(text)).
 * The colon keeps the two hex parts unambiguous if simpleId length varies.
 */
export const hashSegmentId = async (
  crypto: Pick<ICrypto, 'digest'>,
  simpleId: string,
  text: string,
): Promise<string> => {
  const book = simpleId.trim()
  const textHash = await crypto.digest(text, SEGMENT_ID_HASH)
  return crypto.digest(`${book}:${textHash}`, SEGMENT_ID_HASH)
}
