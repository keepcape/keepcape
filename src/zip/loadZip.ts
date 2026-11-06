type ZipModule = typeof import('@zip.js/zip.js')

let zipModule: Promise<ZipModule> | undefined

/**
 * Load zip.js once.
 * Deflate runs in an inlined zip.js worker. Unit tests stay on the caller thread.
 */
export const loadZip = (): Promise<ZipModule> => {
  if (!zipModule) {
    zipModule = import('@zip.js/zip.js').then(async (zip) => {
      if (import.meta.env.VITEST) {
        zip.configure({ useWebWorkers: false })
        return zip
      }
      const { default: ZipWorker } = await import(
        '@zip.js/zip.js/dist/zip-web-worker-native.js?worker&inline'
      )
      zip.configure({
        useWebWorkers: true,
        createWorker: () => new ZipWorker(),
      })
      return zip
    })
  }
  return zipModule
}
