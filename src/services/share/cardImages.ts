import { asApiResult } from '@/api'
import type { IApiClient } from '@/api/IApiClient'

export type ShareCardImage = {
  id?: number
  title?: string
  imageUrl?: string
  width?: number
  height?: number
}

export const fetchShareCardImages = async (apiClient: IApiClient) => {
  const result = asApiResult<ShareCardImage[]>(
    await apiClient.get('/reader/share/cardimages', {}, true),
  )
  if (!result?.success) {
    throw new Error(result?.description || result?.message || '加载分享背景失败')
  }
  return result.data ?? []
}
