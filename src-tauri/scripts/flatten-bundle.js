import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { recordBundleBuilt } from './bundle-built.js'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const targetDir = path.join(root, 'target')
const outputDir = path.join(targetDir, 'release', 'bundle')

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

const isFinalDirectory = (name) => name.endsWith('.app')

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

const removeEntry = (target) => {
  const stat = fs.lstatSync(target, { throwIfNoEntry: false })
  if (!stat) return
  if (stat.isSymbolicLink()) fs.unlinkSync(target)
  else fs.rmSync(target, { recursive: true, force: true })
  console.log(`removed ${path.relative(root, target)}`)
}

const movedFiles = []

const moveToOutput = (from, name) => {
  const to = path.join(outputDir, name)
  if (path.resolve(from) === path.resolve(to)) return
  removeEntry(to)
  fs.renameSync(from, to)
  console.log(`moved ${path.relative(root, to)}`)
  if (fs.statSync(to).isFile()) movedFiles.push(name)
}

for (const bundleDir of bundleDirs) {
  for (const entry of fs.readdirSync(bundleDir, { withFileTypes: true })) {
    const from = path.join(bundleDir, entry.name)
    if (entry.isDirectory()) {
      if (isFinalDirectory(entry.name)) {
        if (bundleDir !== outputDir) moveToOutput(from, entry.name)
        continue
      }
      for (const child of fs.readdirSync(from, { withFileTypes: true })) {
        const childPath = path.join(from, child.name)
        const keep = child.isDirectory() ? isFinalDirectory(child.name) : isFinalFile(child.name)
        if (keep) moveToOutput(childPath, child.name)
      }
      removeEntry(from)
      continue
    }
    if (isFinalFile(entry.name)) {
      if (bundleDir !== outputDir) moveToOutput(from, entry.name)
      continue
    }
    removeEntry(from)
  }
  if (bundleDir !== outputDir) fs.rmSync(bundleDir, { recursive: true, force: true })
}

recordBundleBuilt(movedFiles)
