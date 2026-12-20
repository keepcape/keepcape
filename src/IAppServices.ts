import type { ICheckout } from '@/user-center/plans/ICheckout'
import type { IRestorePurchases } from '@/user-center/IRestorePurchases'
import type { INetdiskCredentials } from '@/netdisk/INetdiskCredentials'
import type { INetdisk } from '@/netdisk/INetdisk'
import type { IGoogleDrive } from '@/bookshelf/google-drive/IGoogleDrive'
import type { ISaveImage } from '@/image/ISaveImage'
import type { ICollectedImage } from '@/image/ICollectedImage'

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
}
