import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const recordPath = path.join(root, 'target', 'bundle-built.json')

const packageSuffixes = ['.app.tar.gz', '.deb', '.rpm', '.dmg', '.msix']

export const isBundlePackage = (name) =>
  !name.endsWith('.sig') && (name === 'latest.json' || packageSuffixes.some((suffix) => name.endsWith(suffix)))

const readNames = () => {
  if (!fs.existsSync(recordPath)) return null
  const parsed = JSON.parse(fs.readFileSync(recordPath, 'utf8'))
  if (!Array.isArray(parsed)) return []
  return parsed.filter((name) => typeof name === 'string')
}

export const resetBundleBuilt = () => {
  fs.mkdirSync(path.dirname(recordPath), { recursive: true })
  fs.writeFileSync(recordPath, '[]\n')
}

export const recordBundleBuilt = (names) => {
  const current = new Set(readNames() ?? [])
  let changed = false
  for (const name of names) {
    if (!name || current.has(name)) continue
    current.add(name)
    changed = true
  }
  if (!changed) return
  fs.mkdirSync(path.dirname(recordPath), { recursive: true })
  fs.writeFileSync(recordPath, `${JSON.stringify([...current], null, 2)}\n`)
}

export const readBundleBuilt = () => readNames()
