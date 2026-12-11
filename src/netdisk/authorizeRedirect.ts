import { combineUrlSegments, stringifyParamters } from '@foxycape/core/kernal/common/url'
import type { IApiClient } from '@/api/IApiClient'
import { asApiResult } from '@/api'
import { isRecord } from '@/lib/is'

export type AuthorizeRedirectInput = {
  provider: string
  customToken: string
  netdisk: boolean
  localNetdisk?: boolean
  message?: boolean
  picker?: boolean
  callback?: string
}

const readRedirect = (data: unknown) => {
  if (!isRecord(data)) {
    return undefined
  }
  const path = data.authorizePath ?? data.AuthorizePath
  const provider = data.provider ?? data.Provider
  const customToken = data.customToken ?? data.CustomToken
  if (typeof path !== 'string' || typeof provider !== 'string' || typeof customToken !== 'string') {
    return undefined
  }
  const readBool = (camel: string, pascal: string) => data[camel] === true || data[pascal] === true
  const callback = data.callback ?? data.Callback
  return {
    authorizePath: path,
    provider,
    customToken,
    netdisk: readBool('netdisk', 'Netdisk'),
    localNetdisk: readBool('localNetdisk', 'LocalNetdisk'),
    message: readBool('message', 'Message'),
    picker: readBool('picker', 'Picker'),
    callback: typeof callback === 'string' && callback ? callback : undefined,
  }
}

/** Ask the unified authorize endpoint for the browser sign-in target, then sign that GET. */
export const createAuthorizeRedirectUrl = async (
  apiClient: IApiClient,
  input: AuthorizeRedirectInput,
): Promise<string> => {
  const result = asApiResult(
    await apiClient.post('/reader/passport/authorize', {
      dataJson: JSON.stringify({
        grant: 'redirect',
        redirect: {
          provider: input.provider,
          customToken: input.customToken,
          netdisk: input.netdisk,
          localNetdisk: input.localNetdisk ?? false,
          message: input.message ?? false,
          picker: input.picker ?? false,
          ...(input.callback ? { callback: input.callback } : {}),
        },
      }),
    }),
  )
  const redirect = readRedirect(result?.success ? result.data : undefined)
  if (!redirect) {
    throw new Error('authorize redirect failed')
  }
  const signed = await apiClient.sign({
    provider: redirect.provider,
    customToken: redirect.customToken,
    netdisk: redirect.netdisk,
    ...(redirect.localNetdisk ? { localNetdisk: true } : {}),
    ...(redirect.message ? { message: true } : {}),
    ...(redirect.picker ? { picker: true } : {}),
    ...(redirect.callback ? { callback: redirect.callback } : {}),
  })
  return `${combineUrlSegments(apiClient.apiSettings.endPoint, redirect.authorizePath)}?${stringifyParamters(signed)}`
}
