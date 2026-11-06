import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const extensionDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const readerPkg = JSON.parse(readFileSync(resolve(extensionDir, '../package.json'), 'utf8'))
const version = readerPkg.version
if (typeof version !== 'string' || version.length === 0) {
  throw new Error('reader/package.json is missing version')
}

const extensionPkgPath = resolve(extensionDir, 'package.json')
const extensionPkgText = readFileSync(extensionPkgPath, 'utf8')
const extensionPkg = JSON.parse(extensionPkgText)
if (extensionPkg.version === version) {
  process.exit(0)
}

const replaced = extensionPkgText.replace(/"version"\s*:\s*"[^"]*"/, `"version": "${version}"`)
if (replaced === extensionPkgText) {
  throw new Error('src-browser-extensions/package.json is missing version')
}
writeFileSync(extensionPkgPath, replaced)
