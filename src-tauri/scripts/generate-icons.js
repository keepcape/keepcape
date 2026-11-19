/**
 * Generate desktop icons from the Keepcape logo.
 *
 * `tauri icon` always writes Android and iOS assets. This app only ships
 * desktop bundles, so those folders are removed after generation.
 *
 *   npm run gen:icons
 *   node scripts/generate-icons.js [path-to-source.svg|png]
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const input = path.resolve(root, process.argv[2] ?? '../public/logo.svg')
const tauriBin = path.join(
  root,
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'tauri.cmd' : 'tauri',
)

if (!fs.existsSync(input)) {
  console.error(`Icon source not found: ${input}`)
  process.exit(1)
}

const result = spawnSync(tauriBin, ['icon', input], {
  cwd: root,
  stdio: 'inherit',
})

if (result.status !== 0) {
  process.exit(result.status ?? 1)
}

for (const name of ['android', 'ios']) {
  fs.rmSync(path.join(root, 'icons', name), { recursive: true, force: true })
  console.log(`removed icons/${name}`)
}
