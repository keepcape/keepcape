import type { IDevice, ILocale } from '@foxycape/core/kernal'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import type { IAccount, IAiQuota } from '@/account'
import type { IApiClient } from '@/api/IApiClient'
import type { AppConfigFile } from '@/config/appConfig'
import type { IClipboard, IFileVisitor } from '@/fileVisitor'
import type { IPayment } from '@/payment/IPayment'
import type { IStorage } from '@/storage/IStorage'
import type { IGlobalWorker } from '@/workers/IGlobalWorker'
import type { INetdiskAuthorize } from '@/netdisk/INetdiskAuthorize'
import type { IAppServices } from '@/IAppServices'
import type { IEventEmitter } from '@foxycape/core/kernal'
import { createAppCache } from '@/cache'
import { createTtsService } from '@/services/tts/createTts'
import type { ITextToSpeech } from '@/services/tts/ITextToSpeech'
import { createUserSession } from '@/user/userQueries'
import type { IUserSession } from '@/user/IUserSession'
import type { INetdiskCredentials } from '@/netdisk/INetdiskCredentials'
import { createCheckout } from '@/user-center/plans/checkout'
import { createRestorePurchases } from '@/user-center/restorePurchases'
import { createNetdiskCredentials } from '@/netdisk/netdiskCredentials'
import { createBaiduNetdisk } from '@/bookshelf/baidu/baidu'
import { createDropboxNetdisk } from '@/bookshelf/dropbox/dropbox'
import { createOneDriveNetdisk } from '@/bookshelf/onedrive/oneDrive'
import { createOpdsCatalog } from '@/bookshelf/opds/opds'
import { createGoogleDrive } from '@/bookshelf/google-drive/googleDrive'
import { createSaveImage } from '@/image/saveImage'
import { createCollectedImage } from '@/image/collectedImage'
import { createAskAiImage } from '@/image/askAi/askAiImage'
import { createReaderMarkerLookup } from '@/services/mark/createReaderMarkerLookup'
import { createLlmServices } from '@/ai/llm/createLlm'

export type CreateAppServicesDeps = {
  device: IDevice
  locale: ILocale
  payment?: IPayment
  appConfig: AppConfigFile
  apiClient: IApiClient
  account: IAccount
  storage: IStorage
  httpClient: IHttpClient
  netdiskAuthorize: INetdiskAuthorize
  globalWorker: IGlobalWorker
  fileVisitor: IFileVisitor
  clipboard: IClipboard
  pickGoogleDriveFiles?: (
    accessToken: string,
  ) => Promise<{ id?: string; name?: string; sizeBytes?: number | string }[] | null>
  netdiskCredentials?: INetdiskCredentials
  events: IEventEmitter
  createTts?: () => Promise<ITextToSpeech>
  userSession?: IUserSession
  aiQuota: IAiQuota
}

export const createNetdiskCredentialsFromHost = (deps: Pick<CreateAppServicesDeps, 'apiClient' | 'storage'>) =>
  createNetdiskCredentials({ apiClient: deps.apiClient, storage: deps.storage })

export const createAppServices = (deps: CreateAppServicesDeps): IAppServices => {
  const userSession = deps.userSession ?? createUserSession()
  const netdiskCredentials =
    deps.netdiskCredentials ??
    createNetdiskCredentials({
      apiClient: deps.apiClient,
      storage: deps.storage,
    })
  const { llm, modelProvider } = createLlmServices(
    {
      apiClient: deps.apiClient,
      account: deps.account,
      aiQuota: deps.aiQuota,
      kv: deps.storage.kv,
      locale: deps.locale,
      isLoggedIn: () => userSession.isLoggedIn(),
    },
    deps.events,
  )
  const netdiskDeps = {
    credentials: netdiskCredentials,
    authorize: deps.netdiskAuthorize,
    httpClient: deps.httpClient,
    device: deps.device,
    worker: deps.globalWorker,
  }
  return {
    checkout: createCheckout({
      device: deps.device,
      payment: deps.payment,
      appConfig: deps.appConfig,
      locale: deps.locale,
    }),
    restorePurchases: createRestorePurchases({
      device: deps.device,
      payment: deps.payment,
      apiClient: deps.apiClient,
      account: deps.account,
      isLoggedIn: () => userSession.isLoggedIn(),
    }),
    netdiskCredentials,
    baidu: createBaiduNetdisk({
      ...netdiskDeps,
      locale: deps.locale,
    }),
    dropbox: createDropboxNetdisk(netdiskDeps),
    googleDrive: createGoogleDrive({
      ...netdiskDeps,
      locale: deps.locale,
      fileVisitor: deps.fileVisitor,
      appConfig: deps.appConfig,
      pickGoogleDriveFiles: deps.pickGoogleDriveFiles,
    }),
    oneDrive: createOneDriveNetdisk(netdiskDeps),
    opds: createOpdsCatalog({
      httpClient: deps.httpClient,
      worker: deps.globalWorker,
    }),
    saveImage: createSaveImage({
      clipboard: deps.clipboard,
      fileVisitor: deps.fileVisitor,
      notice: {
        locale: deps.locale,
        showFile: deps.fileVisitor.showFile?.bind(deps.fileVisitor),
      },
    }),
    collectedImage: createCollectedImage({
      fileVisitor: deps.fileVisitor,
      resizeImage: deps.globalWorker.resizeImage.bind(deps.globalWorker),
    }),
    tts: createTtsService({
      createTts: deps.createTts,
      storage: deps.storage,
      apiClient: { httpClient: deps.httpClient },
      device: deps.device,
      events: deps.events,
      locale: deps.locale,
    }),
    appCache: createAppCache({
      fileVisitor: deps.fileVisitor,
      storage: deps.storage,
      events: deps.events,
    }),
    userSession,
    askAiImage: createAskAiImage(),
    markerLookup: createReaderMarkerLookup(),
    llm,
    modelProvider,
  }
}
