export type DeviceSignKeyRecord = {
  id: string
  privateKeyPkcs8: string
  publicKeySpki: string
}

export type IDeviceSignKeyStorage = {
  get: (id: string) => Promise<DeviceSignKeyRecord | undefined>
  put: (record: DeviceSignKeyRecord) => Promise<void>
}
