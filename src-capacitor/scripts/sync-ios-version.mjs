/**
 * Copy reader/package.json version into the iOS app plist and Xcode project.
 *
 * Usage (from src-capacitor):
 *   node scripts/sync-ios-version.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const capacitorDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const readerPkg = JSON.parse(readFileSync(resolve(capacitorDir, '../package.json'), 'utf8'))
const version = readerPkg.version
if (typeof version !== 'string' || version.length === 0) {
  throw new Error('reader/package.json is missing version')
}

const replacePlistString = (source, key, value) => {
  const pattern = new RegExp(`(<key>${key}</key>\\s*<string>)[^<]*(</string>)`)
  if (!pattern.test(source)) {
    throw new Error(`Info.plist is missing ${key}`)
  }
  return source.replace(pattern, `$1${value}$2`)
}

const replaceBuildSetting = (source, key, value) => {
  const pattern = new RegExp(`${key} = [^;]+;`, 'g')
  const next = source.replace(pattern, `${key} = ${value};`)
  if (next === source && !source.includes(`${key} = ${value};`)) {
    throw new Error(`project.pbxproj is missing ${key}`)
  }
  return next
}

const plistPath = resolve(capacitorDir, 'ios/App/App/Info.plist')
const pbxprojPath = resolve(capacitorDir, 'ios/App/App.xcodeproj/project.pbxproj')

writeFileSync(
  plistPath,
  replacePlistString(
    replacePlistString(readFileSync(plistPath, 'utf8'), 'CFBundleShortVersionString', version),
    'CFBundleVersion',
    version,
  ),
)

writeFileSync(
  pbxprojPath,
  replaceBuildSetting(
    replaceBuildSetting(readFileSync(pbxprojPath, 'utf8'), 'MARKETING_VERSION', version),
    'CURRENT_PROJECT_VERSION',
    version,
  ),
)

console.log(`synced iOS version to ${version}`)
