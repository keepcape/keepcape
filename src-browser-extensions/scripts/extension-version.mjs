import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const extensionDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const readerDir = resolve(extensionDir, '..')

export const readExtensionVersion = () => {
  const pkg = JSON.parse(readFileSync(resolve(readerDir, 'package.json'), 'utf8'))
  if (typeof pkg.version !== 'string' || pkg.version.length === 0) {
    throw new Error('reader/package.json is missing version')
  }
  return pkg.version
}

export const applyManifestVersion = (manifest) => ({
  ...manifest,
  version: readExtensionVersion(),
})
