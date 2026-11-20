import { invoke } from '@tauri-apps/api/core'

let sandboxed: boolean | undefined
const ensured = new Set<string>()

const bookmarkId = (path: string) => {
  const normalized = path.trim().replaceAll('\\', '/')
  if (normalized.length > 1 && normalized.endsWith('/')) {
    return normalized.slice(0, -1)
  }
  return normalized
}

export const isAppSandboxed = async () => {
  if (sandboxed !== undefined) {
    return sandboxed
  }
  try {
    sandboxed = await invoke<boolean>('is_app_sandboxed')
  } catch {
    sandboxed = false
  }
  return sandboxed
}

export const grantBookmark = async (path: string) => {
  const target = bookmarkId(path)
  if (!target || !(await isAppSandboxed())) {
    return
  }
  await invoke('bookmark_grant', { path: target })
  ensured.add(target)
}

export const ensureBookmark = async (path: string) => {
  const target = bookmarkId(path)
  if (!target || ensured.has(target) || !(await isAppSandboxed())) {
    return
  }
  await invoke('bookmark_ensure', { path: target })
  ensured.add(target)
}
