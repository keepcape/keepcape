/**
 * Copy reader/package.json version into the Tauri package metadata.
 * CFBundleShortVersionString and CFBundleVersion both come from tauri.conf.json version.
 *
 * Usage (from src-tauri):
 *   node scripts/sync-version.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const tauriDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const readerPkg = JSON.parse(readFileSync(resolve(tauriDir, '../package.json'), 'utf8'))
const version = readerPkg.version
if (typeof version !== 'string' || version.length === 0) {
  throw new Error('reader/package.json is missing version')
}

const replaceVersionField = (filePath) => {
  const source = readFileSync(filePath, 'utf8')
  const replaced = source.replace(/("version"\s*:\s*")[^"]*(")/, `$1${version}$2`)
  if (replaced === source && !source.includes(`"version": "${version}"`)) {
    throw new Error(`${filePath} is missing version`)
  }
  if (replaced !== source) {
    writeFileSync(filePath, replaced)
  }
}

replaceVersionField(resolve(tauriDir, 'package.json'))
replaceVersionField(resolve(tauriDir, 'tauri.conf.json'))

const cargoPath = resolve(tauriDir, 'Cargo.toml')
const cargo = readFileSync(cargoPath, 'utf8')
const cargoReplaced = cargo.replace(/(\[package\][\s\S]*?^version = ")[^"]+(")/m, `$1${version}$2`)
if (cargoReplaced === cargo && !/^version = ".*"$/m.test(cargo)) {
  throw new Error('Cargo.toml is missing [package] version')
}
if (cargoReplaced !== cargo) {
  writeFileSync(cargoPath, cargoReplaced)
}

console.log(`synced Tauri version to ${version}`)
