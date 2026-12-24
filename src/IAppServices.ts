import type { ICheckout } from '@/user-center/plans/ICheckout'
import type { IRestorePurchases } from '@/user-center/IRestorePurchases'
import type { INetdiskCredentials } from '@/netdisk/INetdiskCredentials'
import type { INetdisk } from '@/netdisk/INetdisk'
import type { IGoogleDrive } from '@/bookshelf/google-drive/IGoogleDrive'
import type { ISaveImage } from '@/image/ISaveImage'
import type { ICollectedImage } from '@/image/ICollectedImage'
import type { IAppCache } from '@/cache'
import type { ITtsService } from '@/services/tts/ITtsService'
import type { IUserSession } from '@/user/IUserSession'
import type { IAskAiImage } from '@/image/askAi/IAskAiImage'
import type { IReaderMarkerLookup } from '@/services/mark/IReaderMarkerLookup'
import type { ILlmClient } from '@/ai/llm/ILlmClient'
import type { ILlmModelProvider } from '@/ai/llm/model/ILlmModelProvider'

export type IAppServices = {
  checkout: ICheckout
  restorePurchases: IRestorePurchases
  netdiskCredentials: INetdiskCredentials
  baidu: INetdisk
  dropbox: INetdisk
  googleDrive: IGoogleDrive
  oneDrive: INetdisk
  opds: INetdisk
  saveImage: ISaveImage
  collectedImage: ICollectedImage
  tts: ITtsService
  appCache: IAppCache
  userSession: IUserSession
  askAiImage: IAskAiImage
  markerLookup: IReaderMarkerLookup
  llm: ILlmClient
  modelProvider: ILlmModelProvider
}
