/**
 * Generate Chrome/Edge toolbar icons from the Keepcape logo.
 * Source of truth: reader/public/logo.svg
 *
 * Usage (from src-browser-extensions):
 *   npm i -D --no-save sharp
 *   node scripts/generate-icons.mjs [path-to-source.svg|png]
 */
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const extensionDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const imagesDir = resolve(extensionDir, 'app/images')
const SOURCE = process.argv[2] || resolve(extensionDir, '../public/logo.svg')

mkdirSync(imagesDir, { recursive: true })

for (const size of [48, 96]) {
  const out = resolve(imagesDir, `logo-${size}x${size}.png`)
  await sharp(SOURCE)
    .resize(size, size, { fit: 'contain', background: { r: 20, g: 174, b: 92, alpha: 1 } })
    .png()
    .toFile(out)
  console.log(`wrote ${out}`)
}
