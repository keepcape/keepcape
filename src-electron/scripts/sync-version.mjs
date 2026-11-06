import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const electronDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const readerPkg = JSON.parse(readFileSync(resolve(electronDir, '../package.json'), 'utf8'))
const version = readerPkg.version
if (typeof version !== 'string' || version.length === 0) {
  throw new Error('reader/package.json is missing version')
}

const electronPkgPath = resolve(electronDir, 'package.json')
const electronPkgText = readFileSync(electronPkgPath, 'utf8')
const electronPkg = JSON.parse(electronPkgText)
if (electronPkg.version === version) {
  process.exit(0)
}

const replaced = electronPkgText.replace(/"version"\s*:\s*"[^"]*"/, `"version": "${version}"`)
if (replaced === electronPkgText) {
  throw new Error('src-electron/package.json is missing version')
}
writeFileSync(electronPkgPath, replaced)
