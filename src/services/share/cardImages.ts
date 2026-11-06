import { asApiResult } from '@/account/apiResult'
import { getHostContext } from '@/hostContext'

export type ShareCardImage = {
  id?: number
  title?: string
  imageUrl?: string
  width?: number
  height?: number
}

export const fetchShareCardImages = async () => {
  const result = asApiResult<ShareCardImage[]>(
    await getHostContext().apiClient.get('/reader/share/cardimages', {}, true),
  )
  if (!result?.success) {
    throw new Error(result?.description || result?.message || '加载分享背景失败')
  }
  return result.data ?? []
}
