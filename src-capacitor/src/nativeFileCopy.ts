import { KeepcapeCapacitor } from 'keepcape-plugin'

/** Copy on the native side. The file bytes never enter the web view. */
export const copyFileNatively = async (url: string, fileName?: string) => {
  const result = await KeepcapeCapacitor.copyFile({ url, fileName }).catch(() => null)
  return result?.uri ?? ''
}
