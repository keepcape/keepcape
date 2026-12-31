import type { IHttpClient, ResponseType } from '@foxycape/core/kernal/network/IHttpClient'

const isArray = (value: unknown): value is unknown[] =>
  Object.prototype.toString.call(value) === '[object Array]'

/** Load and merge JSON config files. Failed URLs are skipped. */
export const getConfig = async <T>(
  httpClient: IHttpClient,
  urls: string[],
  defaultValue: T,
  responseType?: ResponseType,
): Promise<T> => {
  if (!urls || urls.length === 0) {
    return {} as T
  }
  const kind = responseType ?? 'json'
  const datas: T[] = []
  let dataIsArray = false
  for (const url of urls) {
    try {
      const data = await httpClient.get(url, { responseType: kind })
      if (data) {
        if (!dataIsArray) {
          dataIsArray = isArray(data)
        }
        datas.push(data as T)
      }
    } catch (error) {
      console.log(error)
    }
  }
  if (datas.length === 0) {
    return defaultValue
  }
  if (defaultValue) {
    return Object.assign(defaultValue as object, ...datas) as T
  }
  if (dataIsArray) {
    return Object.assign([], ...datas) as T
  }
  return Object.assign({}, ...datas) as T
}
