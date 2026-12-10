import { normalizeFormatExtension } from './formatCatalog'
import type { MediaTypeHost } from './MediaTypeHost'

const claimedByHost = new WeakMap<MediaTypeHost, Set<string>>()

/** Extensions already bound to this host are omitted, so a second open does not register twice. */
export const claimHostExtensions = (host: MediaTypeHost, extensions: readonly string[]) => {
  let claimed = claimedByHost.get(host)
  if (!claimed) {
    claimed = new Set()
    claimedByHost.set(host, claimed)
  }
  const next: string[] = []
  for (const extension of extensions) {
    const key = normalizeFormatExtension(extension)
    if (!key || claimed.has(key)) {
      continue
    }
    claimed.add(key)
    next.push(extension)
  }
  return next
}
