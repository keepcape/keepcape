import { Device } from '@capacitor/device'
import { WebBrowser } from '@foxycape/core/kernal/device/WebBrowser'
import type { DeviceInfo, DeviceType, HostType, IDevice, OSType } from '@foxycape/core/kernal/device/IDevice'

export class NativeDevice implements IDevice {
  private readonly fallback = new WebBrowser()
  private nativeId?: string
  private nativeOs?: string
  private nativeOsVersion?: string
  private nativeModel?: string

  hydrate = async () => {
    try {
      const info = await Device.getInfo()
      this.nativeOs = info.platform
      this.nativeOsVersion = info.osVersion
      this.nativeModel = info.model
    } catch {
      // keep UA fallback
    }
  }

  /** Reads the platform device id. Call only after the privacy consent gate. */
  readNativeId = async () => {
    if (this.nativeId) {
      return this.nativeId
    }
    try {
      this.nativeId = (await Device.getId()).identifier
    } catch {
      // keep generated id
    }
    return this.nativeId
  }

  getModel() {
    return this.nativeModel || this.fallback.getModel()
  }

  getDeviceType(): DeviceType {
    const os = this.getOS(true)
    if (os === 'ios') {
      return 'mobileIOS'
    }
    if (os === 'android') {
      return 'mobileAndroid'
    }
    return 'mobile'
  }

  getHostType(): HostType {
    return 'native'
  }

  getInfo(): DeviceInfo {
    const info = this.fallback.getInfo()
    info.deviceToken = this.getId()
    info.osType = this.getOS(true)
    info.osVersion = this.getOSVersion()
    info.deviceSize = 'mobile'
    return info
  }

  getId(): string {
    return this.nativeId || this.fallback.getId()
  }

  getOS(removeWhiteSpace?: boolean): OSType {
    if (this.nativeOs) {
      const normalized = this.nativeOs.toLowerCase().replace(/\s+/g, '')
      return (removeWhiteSpace ? normalized : this.nativeOs) as OSType
    }
    return this.fallback.getOS(removeWhiteSpace)
  }

  getOSVersion(): string {
    return this.nativeOsVersion || this.fallback.getOSVersion()
  }

  getArch() {
    return this.fallback.getArch()
  }

  getLanguage(defaultLanguage?: string, excludeRegion?: boolean, supportedLanguages?: string[]) {
    return this.fallback.getLanguage(defaultLanguage, excludeRegion, supportedLanguages)
  }

  getOSThemeName() {
    return this.fallback.getOSThemeName()
  }
}
