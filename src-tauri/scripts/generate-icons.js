/**
 * Generate desktop icons from the Keepcape logo.
 *
 * `tauri icon` always writes Android and iOS assets. This app only ships
 * desktop bundles, so those folders are removed after generation.
 * macOS icon.icns is then rewritten with the same Dock inset Electron uses
 * (`42/512` on each side). Windows and Linux assets stay full-bleed.
 *
 *   npm i -D --no-save sharp png2icons
 *   npm run gen:icons
 *   node scripts/generate-icons.js [path-to-source.svg|png]
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import png2icons from 'png2icons'
import sharp from 'sharp'

const MACOS_ICON_MARGIN_RATIO = 42 / 512

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const input = path.resolve(root, process.argv[2] ?? '../public/logo.svg')
const tauriBin = path.join(
  root,
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'tauri.cmd' : 'tauri',
)

const insetMacosPng = async (source, size) => {
  const margin = Math.round(size * MACOS_ICON_MARGIN_RATIO)
  const inner = size - margin * 2
  const logo = await sharp(source)
    .resize(inner, inner, { fit: 'fill', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer()
  return sharp({
    create: {
      width: size,
      height: size,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([{ input: logo, left: margin, top: margin }])
    .png()
    .toBuffer()
}

const writeMacosIcns = async () => {
  const master = await sharp(input)
    .resize(1024, 1024, {
      fit: 'fill',
      kernel: sharp.kernel.lanczos3,
    })
    .png()
    .toBuffer()
  const macosMaster = await insetMacosPng(master, 1024)
  const icns = png2icons.createICNS(macosMaster, png2icons.BILINEAR, 0)
  if (!icns) {
    throw new Error('Failed to create ICNS')
  }
  fs.writeFileSync(path.join(root, 'icons', 'icon.icns'), icns)
  console.log('wrote icons/icon.icns (macOS inset)')
}

const main = async () => {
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

  await writeMacosIcns()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
