import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const bundleDir = path.join(root, 'target', 'release', 'bundle')

if (!fs.existsSync(bundleDir)) {
  console.log(`No bundle directory at ${bundleDir}`)
  process.exit(0)
}

const formatDirs = fs.readdirSync(bundleDir, { withFileTypes: true }).filter((entry) => entry.isDirectory())
for (const formatDir of formatDirs) {
  const sourceDir = path.join(bundleDir, formatDir.name)
  for (const name of fs.readdirSync(sourceDir)) {
    const from = path.join(sourceDir, name)
    const to = path.join(bundleDir, name)
    if (fs.existsSync(to)) {
      console.error(`Bundle output already exists: ${to}`)
      process.exit(1)
    }
    fs.renameSync(from, to)
    console.log(`moved ${path.relative(root, to)}`)
  }
  fs.rmdirSync(sourceDir)
}
