import type { AppPackageConfigFile } from '@/config/appConfig'

export const LINUX_APP_DOWNLOAD_PAGE = 'https://www.keepcape.com/download'

export const selectLinuxAppPackageHref = (
  packages: AppPackageConfigFile[] | undefined,
  format: string,
  arch: string,
) => {
  const href = packages?.find(
    (item) => item.platform === 'linux' && item.group === format && item.arch === arch,
  )?.href?.trim()
  return href || LINUX_APP_DOWNLOAD_PAGE
}
