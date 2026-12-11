export const ResponseCode = {
  InvalidApiVersion: 10,
  InvalidToken: 11,
  OutOfRequestTimes: 12,
  InvalidCallId: 13,
  LackParameter: 14,
  InvalidTimestamp: 15,
  InvalidParameter: 16,
  InvalidAccessToken: 17,
  AccessTokenExpired: 18,
  RefreshTokenExpired: 19,
  NoRecord: 20,
  Exception: 21,
  ExecuteFailed: 22,
  InvalidPassword: 31,
  LockedUser: 32,
  Inactived: 33,
  NotLogin: 34,
  InvalidPermission: 35,
  DisabledCloudDataSync: 40,
  Success: 200,
  OutofMonthlyTtsCharacterCount: 404,
  OutofAvailableAITokenCount: 420,
} as const

export type ResponseCodeValue = (typeof ResponseCode)[keyof typeof ResponseCode]

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const isNotLoginValue = (value: unknown) =>
  value === ResponseCode.NotLogin || value === String(ResponseCode.NotLogin)

const isOutOfAvailableAITokenValue = (value: unknown) =>
  value === ResponseCode.OutofAvailableAITokenCount ||
  value === String(ResponseCode.OutofAvailableAITokenCount)

const matchesEnvelopeCode = (
  response: unknown,
  isValue: (value: unknown) => boolean,
) => {
  if (isValue(response)) {
    return true
  }
  if (!isRecord(response)) {
    return false
  }
  return isValue(response.code) || isValue(response.data)
}

/** API envelope uses `code` or `data` for NotLogin (34). */
export const isNotLoginResponse = (response: unknown) =>
  matchesEnvelopeCode(response, isNotLoginValue)

/** API envelope uses `code` or `data` for OutofAvailableAITokenCount (420). */
export const isOutOfAvailableAITokenResponse = (response: unknown) =>
  matchesEnvelopeCode(response, isOutOfAvailableAITokenValue)
