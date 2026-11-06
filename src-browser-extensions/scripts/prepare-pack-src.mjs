import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { applyManifestVersion } from './extension-version.mjs'

const extensionDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const appDir = resolve(extensionDir, 'app')
const packSrc = resolve(extensionDir, 'dist/pack-src')

const parseVendor = () => {
  const flagIndex = process.argv.indexOf('--vendor')
  const vendor = flagIndex >= 0 ? process.argv[flagIndex + 1] : process.env.EXTENSION_VENDOR
  if (vendor === 'chrome' || vendor === 'edge') {
    return vendor
  }
  return 'chrome'
}

const copyInto = (from, to) => {
  if (!existsSync(from)) {
    throw new Error(`Missing extension file: ${from}`)
  }
  mkdirSync(dirname(to), { recursive: true })
  cpSync(from, to, { recursive: true })
}

export const preparePackSrc = (vendor = parseVendor()) => {
  mkdirSync(packSrc, { recursive: true })
  const manifestDest = resolve(packSrc, 'manifest.json')
  copyInto(resolve(appDir, 'manifest.json'), manifestDest)
  const manifest = applyManifestVersion(JSON.parse(readFileSync(manifestDest, 'utf8')))
  writeFileSync(manifestDest, `${JSON.stringify(manifest, null, 2)}\n`)
  copyInto(resolve(appDir, 'background.js'), resolve(packSrc, 'background.js'))
  copyInto(resolve(appDir, '_locales'), resolve(packSrc, '_locales'))
  copyInto(resolve(appDir, 'images'), resolve(packSrc, 'images'))
  copyInto(resolve(appDir, 'rules'), resolve(packSrc, 'rules'))
  copyInto(resolve(appDir, 'config', vendor), resolve(packSrc, 'config'))
}

const isDirectRun = process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])
if (isDirectRun) {
  const vendor = parseVendor()
  preparePackSrc(vendor)
  console.log(`Prepared pack-src for ${vendor}`)
}
