import { FileUrlParserOptions } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import type { FileVisitorOptions, TrackedDownload } from './IFileVisitor'

export const bindTrackedDownload = (
  trackDownload: FileVisitorOptions['trackDownload'] | undefined,
  options?: FileUrlParserOptions,
): TrackedDownload => {
  if (trackDownload) {
    return trackDownload(options)
  }
  return {
    options: options ?? new FileUrlParserOptions(),
    stop: () => undefined,
  }
}
