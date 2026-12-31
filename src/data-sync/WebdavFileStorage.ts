import { WebdavFileStorage, type IFileStorage } from './sync-source'

export type WebdavFileStorageOptions = {
  baseUrl: string
  username: string
  password: string
  root?: string
}

/** WebDAV bytes. Account credentials stay in the reader request wrapper. */
export const createWebdavFileStorage = (options: WebdavFileStorageOptions): IFileStorage => {
  const auth = `Basic ${btoa(`${options.username}:${options.password}`)}`
  return new WebdavFileStorage({
    baseUrl: options.baseUrl,
    root: options.root,
    request: (input, init) => {
      const headers = new Headers(init?.headers)
      headers.set('Authorization', auth)
      return fetch(input, { ...init, headers })
    },
  })
}
