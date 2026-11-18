import { WebBrowser } from '@foxycape/core/kernal/device/WebBrowser'
import type { ArchType, DeviceInfo, DeviceType, HostType, IDevice, OSType } from '@foxycape/core/kernal/device/IDevice'
import { arch, platform, version } from '@tauri-apps/plugin-os'

const DEVICE_ID_KEY = 'keepcape.tauri.deviceId'

const readDeviceId = () => {
  const existing = localStorage.getItem(DEVICE_ID_KEY)?.replaceAll('-', '').trim()
  if (existing) {
    return existing
  }
  const created = (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}${Math.random()}`).replaceAll('-', '')
  localStorage.setItem(DEVICE_ID_KEY, created)
  return created
}

const normalizeArch = (value: string): ArchType => {
  const normalized = value.toLowerCase()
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

export class TauriDevice implements IDevice {
  private readonly fallback = new WebBrowser()
  private readonly machineId = readDeviceId()
  private readonly osPlatform = platform()
  private readonly osVersion = version()
  private readonly osArch = arch()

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
    return this.machineId
  }

  getOS(removeWhiteSpace?: boolean): OSType {
    if (removeWhiteSpace) {
      return this.osPlatform.replace(/[\s]+/gi, '') as OSType
    }
    return this.osPlatform as OSType
  }

  getOSVersion(): string {
    return this.osVersion || this.fallback.getOSVersion()
  }

  getArch(): ArchType {
    return normalizeArch(this.osArch)
  }

  getLanguage(defaultLanguage?: string, excludeRegion?: boolean, supportedLanguages?: string[]) {
    return this.fallback.getLanguage(defaultLanguage, excludeRegion, supportedLanguages)
  }

  getOSThemeName() {
    return this.fallback.getOSThemeName()
  }
}
