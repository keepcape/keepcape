import type { IDevice } from '@foxycape/core/kernal'
import { ensureDeviceSignMaterial } from './deviceSignKey'
import { ResponseCode } from './ApiConstants'
import type { IApiClient } from './IApiClient'
import type { IKVStorage } from '@/storage/IKVStorage'
import type { DeviceSignKeyStoreSource } from './deviceSignKey'

export const DEVICE_REGIST_PATH = '/reader/device/regist'

const REGISTERED_KEY_TABLE = 'deviceRegistration'
const REGISTERED_KEY_ID = 'publicKeySpki'

export type DeviceRegistApiResult = {
  success?: boolean
  code?: number
  description?: string
}

export type DeviceServiceDeps = {
  apiClient: Pick<IApiClient, 'post'>
  device: IDevice
  storage: Pick<IKVStorage, 'get' | 'set'>
  getCurrentLanguage: () => string
  deviceSignKeyStore: DeviceSignKeyStoreSource
}

/**
 * Registers this install with `/reader/device/regist`.
 * `dataJson` stays the device info plus the current language. The ECDSA public key
 * travels on the signed form as `X_Public_SignPublicKey`, not inside `dataJson`.
 */
export class DeviceService {
  /** Public key that completed registration in this process. */
  private registeredPublicKeySpki: string | null = null
  /** In-flight or already successful registration. Cleared after a failure so the next call retries. */
  private registrationPromise: Promise<void> | null = null

  constructor(private readonly deps: DeviceServiceDeps) {}

  /**
   * Register this install for the current ECDSA public key when it is not already stored.
   * Concurrent callers share one request. A failure rejects and the next call tries again.
   */
  ensureRegistered = (): Promise<void> => {
    if (this.registrationPromise) {
      return this.registrationPromise
    }
    this.registrationPromise = this.registerOnce()
    return this.registrationPromise
  }

  private registerOnce = async (): Promise<void> => {
    try {
      const material = await ensureDeviceSignMaterial(this.deps.deviceSignKeyStore)
      if (await this.hasRegisteredKey(material.publicKeySpki)) {
        this.registeredPublicKeySpki = material.publicKeySpki
        return
      }
      const result = await this.registerDevice()
      if (!this.isRegistrationSuccess(result)) {
        const description =
          result !== false && result.description
            ? result.description
            : 'Device registration failed.'
        throw new Error(description)
      }
      await this.deps.storage.set(REGISTERED_KEY_TABLE, REGISTERED_KEY_ID, material.publicKeySpki)
      this.registeredPublicKeySpki = material.publicKeySpki
    } catch (error) {
      this.registrationPromise = null
      throw error
    }
  }

  private hasRegisteredKey = async (publicKeySpki: string): Promise<boolean> => {
    if (this.registeredPublicKeySpki === publicKeySpki) {
      return true
    }
    const stored = await this.deps.storage.get<string>(REGISTERED_KEY_TABLE, REGISTERED_KEY_ID)
    return stored === publicKeySpki
  }

  private isRegistrationSuccess = (
    result: DeviceRegistApiResult | false,
  ): boolean => {
    if (result === false) {
      return false
    }
    return result.success === true || result.code === ResponseCode.Success
  }

  /** Same body the host used to post: device info plus the current language. */
  buildDevicePayload = (): Record<string, unknown> => {
    return {
      ...this.deps.device.getInfo(),
      currentLanguage: this.deps.getCurrentLanguage(),
    }
  }

  registerDevice = async (): Promise<DeviceRegistApiResult | false> => {
    const raw = await this.deps.apiClient.post(
      DEVICE_REGIST_PATH,
      { dataJson: JSON.stringify(this.buildDevicePayload()) },
      true,
    )
    if (raw === false) {
      return false
    }
    return this.parseResult(raw)
  }

  private parseResult = (json: unknown): DeviceRegistApiResult => {
    if (!json || typeof json !== 'object') {
      return {}
    }
    const raw = json as Record<string, unknown>
    return {
      success: typeof raw.success === 'boolean' ? raw.success : undefined,
      code: typeof raw.code === 'number' ? raw.code : undefined,
      description: typeof raw.description === 'string' ? raw.description : undefined,
    }
  }
}
