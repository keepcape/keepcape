/**
 * Copy reader/package.json version into the Harmony package metadata.
 * versionCode keeps the existing layout: 2.3.2 -> 2030002.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const harmonyDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const readReaderVersion = () => {
  const readerPkg = JSON.parse(readFileSync(resolve(harmonyDir, '../package.json'), 'utf8'))
  const version = typeof readerPkg.version === 'string' ? readerPkg.version.trim() : ''
  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error('reader/package.json version must be major.minor.patch')
  }
  const [major, minor, patch] = version.split('.').map((part) => Number(part))
  return {
    version,
    versionCode: major * 1000000 + minor * 10000 + patch,
  }
}

const replaceVersionField = (filePath, version) => {
  const source = readFileSync(filePath, 'utf8')
  const replaced = source.replace(/("version"\s*:\s*")[^"]*(")/, `$1${version}$2`)
  if (!replaced.includes(`"version": "${version}"`)) {
    throw new Error(`${filePath} is missing version`)
  }
  if (replaced !== source) {
    writeFileSync(filePath, replaced)
  }
}

export const syncHarmonyVersion = () => {
  const synced = readReaderVersion()
  replaceVersionField(resolve(harmonyDir, 'package.json'), synced.version)
  replaceVersionField(resolve(harmonyDir, 'harmony/oh-package.json5'), synced.version)
  replaceVersionField(resolve(harmonyDir, 'harmony/entry/oh-package.json5'), synced.version)

  const appJsonPath = resolve(harmonyDir, 'harmony/AppScope/app.json5')
  const source = readFileSync(appJsonPath, 'utf8')
  const replaced = source
    .replace(/("versionName"\s*:\s*")[^"]*(")/, `$1${synced.version}$2`)
    .replace(/("versionCode"\s*:\s*)\d+/, `$1${synced.versionCode}`)
  if (!replaced.includes(`"versionName": "${synced.version}"`) || !replaced.includes(`"versionCode": ${synced.versionCode}`)) {
    throw new Error('AppScope/app.json5 is missing versionName or versionCode')
  }
  if (replaced !== source) {
    writeFileSync(appJsonPath, replaced)
  }

  console.log(`synced Harmony version to ${synced.version} (${synced.versionCode})`)
  return synced
}

const isDirectRun = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href
if (isDirectRun) {
  syncHarmonyVersion()
}
