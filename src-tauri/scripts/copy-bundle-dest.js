import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const bundleDir = path.join(root, 'target', 'release', 'bundle')
const propertiesPath = path.join(root, 'bundle-dest.properties')

const finalSuffixes = [
  '.app.tar.gz.sig',
  '.app.tar.gz',
  '.deb.sig',
  '.rpm.sig',
  '.deb',
  '.rpm',
  '.dmg',
  '.msix',
]

const isFinalFile = (name) => name === 'latest.json' || finalSuffixes.some((suffix) => name.endsWith(suffix))

const fail = (message) => {
  console.error(message)
  process.exit(1)
}

const parseProperties = (filePath) => {
  const props = {}
  for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const idx = trimmed.indexOf('=')
    if (idx === -1) continue
    props[trimmed.slice(0, idx).trim()] = trimmed.slice(idx + 1).trim()
  }
  return props
}

const toLocalPath = (dest) => {
  const win = /^([A-Za-z]):[\\/](.*)$/.exec(dest)
  if (!win) return dest
  if (process.platform !== 'linux' || !fs.existsSync('/mnt')) return dest
  const mount = `/mnt/${win[1].toLowerCase()}`
  if (!fs.existsSync(mount)) {
    fail(`Windows drive ${win[1].toUpperCase()}: is not mounted at ${mount}`)
  }
  const rest = win[2].replace(/\\/g, '/').replace(/^\/+/, '')
  return rest ? `${mount}/${rest}` : mount
}

if (!fs.existsSync(propertiesPath)) {
  console.log('skip copy: no bundle-dest.properties')
  process.exit(0)
}

const dest = parseProperties(propertiesPath).DEST ?? ''
if (!dest) {
  console.log('skip copy: DEST is empty')
  process.exit(0)
}

if (!fs.existsSync(bundleDir)) {
  console.log(`skip copy: no bundle directory at ${bundleDir}`)
  process.exit(0)
}

const destDir = toLocalPath(dest)
fs.mkdirSync(destDir, { recursive: true })

let copied = 0
for (const entry of fs.readdirSync(bundleDir, { withFileTypes: true })) {
  if (!entry.isFile() || !isFinalFile(entry.name)) continue
  const to = path.join(destDir, entry.name)
  fs.copyFileSync(path.join(bundleDir, entry.name), to)
  console.log(`copied ${to}`)
  copied += 1
}

if (copied === 0) console.log(`No final bundle files in ${bundleDir}`)
