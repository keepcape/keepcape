export { HttpClient } from '@foxycape/core/kernal/network/HttpClient'
export type {
  HttpClientOptions,
  IHttpClient,
  RequestBodyType,
  ResponseType,
} from '@foxycape/core/kernal/network/IHttpClient'

export { ApiClient } from './ApiClient'
export {
  ResponseCode,
  isNotLoginResponse,
  isOutOfAvailableAITokenResponse,
  type ResponseCodeValue,
} from './ApiConstants'
export type { ApiSettings, FileInfo, IApiClient } from './IApiClient'
export { Result, SimpleDataList } from './types'
export { asApiResult, isRecord, type ApiResult } from './apiResult'
