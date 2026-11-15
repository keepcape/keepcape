import { WebBrowser } from '@foxycape/core/kernal/device/WebBrowser'
import type { ArchType, DeviceInfo, DeviceType, HostType, IDevice, OSType } from '@foxycape/core/kernal/device/IDevice'

export type ElectronOsInfo = {
  platform?: string
  version?: string
  arch?: string
}

export class ElectronDevice implements IDevice {
  private readonly fallback = new WebBrowser()
  private readonly machineId?: string
  private readonly osInfo?: ElectronOsInfo

  constructor(machineId?: string, osInfo?: ElectronOsInfo) {
    this.machineId = machineId?.replaceAll('-', '').trim() || undefined
    this.osInfo = osInfo
  }

  getModel() {
    return this.fallback.getModel()
  }

  getDeviceType(): DeviceType {
    return 'desktop'
  }

  getHostType(): HostType {
    return 'native'
  }

  getInfo(): DeviceInfo {
    const info = this.fallback.getInfo()
    info.deviceToken = this.getId()
    info.osType = this.getOS(true)
    info.osVersion = this.getOSVersion()
    info.deviceSize = 'desktop'
    return info
  }

  getId(): string {
    if (this.machineId) {
      return this.machineId
    }
    return this.fallback.getId()
  }

  getOS(removeWhiteSpace?: boolean): OSType {
    const platform = this.osInfo?.platform
    if (platform) {
      const normalized = platform.toLowerCase().replace(/[\s]+/gi, '')
      if (removeWhiteSpace) {
        return normalized as OSType
      }
      return (this.osInfo?.platform ?? normalized) as OSType
    }
    return this.fallback.getOS(removeWhiteSpace)
  }

  getOSVersion(): string {
    return this.osInfo?.version || this.fallback.getOSVersion()
  }

  getArch(): ArchType {
    const arch = this.osInfo?.arch
    if (!arch) {
      return this.fallback.getArch()
    }
    const normalized = arch.toLowerCase()
    if (normalized === 'x86_64' || normalized === 'amd64') {
      return 'x64'
    }
    if (normalized === 'i386' || normalized === 'ia32') {
      return 'x86'
    }
    if (normalized === 'aarch64') {
      return 'arm64'
    }
    return normalized as ArchType
  }

  getLanguage(defaultLanguage?: string, excludeRegion?: boolean, supportedLanguages?: string[]) {
    return this.fallback.getLanguage(defaultLanguage, excludeRegion, supportedLanguages)
  }

  getOSThemeName() {
    return this.fallback.getOSThemeName()
  }
}
