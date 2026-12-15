import { WebBrowser } from '@foxycape/core/kernal/device/WebBrowser'
import type { ArchType, DeviceInfo, DeviceType, HostType, IDevice, OSType } from '@foxycape/core/kernal/device/IDevice'
import { callHarmony, type HarmonyDeviceProfile } from './HarmonyBridge'

const toDeviceType = (kind: string | undefined): DeviceType => {
  if (kind === '2in1') {
    return 'desktop'
  }
  if (kind === 'tablet') {
    return 'pad'
  }
  return 'mobile'
}

const toDeviceSize = (kind: DeviceType) => {
  if (kind === 'desktop') {
    return 'desktop'
  }
  if (kind === 'pad') {
    return 'pad'
  }
  return 'mobile'
}

export class HarmonyDevice implements IDevice {
  private readonly fallback = new WebBrowser()
  private profile?: HarmonyDeviceProfile

  hydrate = async (options?: { includeId?: boolean }) => {
    this.profile = await callHarmony<HarmonyDeviceProfile>('getDevice', {
      includeId: options?.includeId === true,
    })
  }

  /** Reads the stable device id. Call only after the privacy consent gate. */
  readStableId = async () => {
    const profile = await callHarmony<HarmonyDeviceProfile>('getDevice', { includeId: true })
    if (this.profile) {
      this.profile.id = profile.id
      return
    }
    this.profile = profile
  }

  getModel() {
    return this.profile?.model || this.fallback.getModel()
  }

  getDeviceType(): DeviceType {
    return toDeviceType(this.profile?.deviceType)
  }

  getHostType(): HostType {
    return 'native'
  }

  getInfo(): DeviceInfo {
    const info = this.fallback.getInfo()
    const deviceType = this.getDeviceType()
    info.deviceToken = this.getId()
    info.osType = this.getOS(true)
    info.osVersion = this.getOSVersion()
    info.deviceSize = toDeviceSize(deviceType)
    return info
  }

  getId(): string {
    return this.profile?.id || this.fallback.getId()
  }

  getOS(removeWhiteSpace?: boolean): OSType {
    const name = 'harmonyos'
    return (removeWhiteSpace ? name : 'HarmonyOS') as OSType
  }

  getOSVersion(): string {
    return this.profile?.osVersion || this.fallback.getOSVersion()
  }

  getArch(): ArchType {
    return (this.profile?.arch || this.fallback.getArch()) as ArchType
  }

  getLanguage(defaultLanguage?: string, excludeRegion?: boolean, supportedLanguages?: string[]) {
    return this.fallback.getLanguage(defaultLanguage, excludeRegion, supportedLanguages)
  }

  getOSThemeName() {
    return this.fallback.getOSThemeName()
  }
}
