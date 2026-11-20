import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const targetDir = path.join(root, 'target')
const outputDir = path.join(targetDir, 'release', 'bundle')

if (!fs.existsSync(targetDir)) {
  console.log(`No target directory at ${targetDir}`)
  process.exit(0)
}

const bundleDirs = []
if (fs.existsSync(outputDir)) bundleDirs.push(outputDir)
for (const entry of fs.readdirSync(targetDir, { withFileTypes: true })) {
  if (!entry.isDirectory() || entry.name === 'release' || entry.name === 'debug') continue
  const bundleDir = path.join(targetDir, entry.name, 'release', 'bundle')
  if (fs.existsSync(bundleDir)) bundleDirs.push(bundleDir)
}

if (bundleDirs.length === 0) {
  console.log(`No bundle directory at ${outputDir}`)
  process.exit(0)
}

fs.mkdirSync(outputDir, { recursive: true })

const moveToOutput = (from, name) => {
  const to = path.join(outputDir, name)
  if (path.resolve(from) === path.resolve(to)) return
  if (fs.existsSync(to)) fs.rmSync(to, { recursive: true, force: true })
  fs.renameSync(from, to)
  console.log(`moved ${path.relative(root, to)}`)
}

for (const bundleDir of bundleDirs) {
  for (const entry of fs.readdirSync(bundleDir, { withFileTypes: true })) {
    const from = path.join(bundleDir, entry.name)
    if (entry.isDirectory() && !entry.name.endsWith('.app')) {
      for (const name of fs.readdirSync(from)) {
        moveToOutput(path.join(from, name), name)
      }
      fs.rmdirSync(from)
      continue
    }
    if (bundleDir !== outputDir) moveToOutput(from, entry.name)
  }
  if (bundleDir !== outputDir) fs.rmSync(bundleDir, { recursive: true, force: true })
}
