/**
 * Generate Electron / electron-builder icons from the Keepcape logo.
 * Source of truth: reader/public/logo.svg
 *
 * Usage (from src-electron):
 *   npm i -D --no-save sharp png2icons
 *   node scripts/generate-icons.mjs [path-to-source.svg|png]
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import png2icons from 'png2icons'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')

const SOURCE = process.argv[2]
  || path.resolve(root, '../public/logo.svg')

const iconsDir = path.join(root, 'icons')
const linuxIconsDir = path.join(iconsDir, 'linux')
const appxDir = path.join(root, 'build', 'appx')

const ensureDir = (dir) => fs.mkdirSync(dir, { recursive: true })

const MACOS_ICON_MARGIN_RATIO = 42 / 512

const insetMacosPng = async (input, size) => {
  const margin = Math.round(size * MACOS_ICON_MARGIN_RATIO)
  const inner = size - margin * 2
  const logo = await sharp(input)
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

const resizePng = async (input, size, outPath) => {
  await sharp(input)
    .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toFile(outPath)
  console.log(`wrote ${path.relative(root, outPath)} (${size}x${size})`)
}

const writeWideLogo = async (input, width, height, logoSize, outPath) => {
  const logo = await sharp(input)
    .resize(logoSize, logoSize, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer()
  await sharp({
    create: {
      width,
      height,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 255 },
    },
  })
    .composite([{ input: logo, gravity: 'centre' }])
    .png()
    .toFile(outPath)
  console.log(`wrote ${path.relative(root, outPath)} (${width}x${height})`)
}

const main = async () => {
  if (!fs.existsSync(SOURCE)) {
    throw new Error(`Source logo not found: ${SOURCE}`)
  }

  ensureDir(iconsDir)
  ensureDir(linuxIconsDir)
  ensureDir(appxDir)

  // Master 1024×1024 (electron-builder recommended)
  const master1024Path = path.join(iconsDir, 'icon-1024.png')
  await sharp(SOURCE)
    .resize(1024, 1024, {
      fit: 'fill',
      kernel: sharp.kernel.lanczos3,
    })
    .png()
    .toFile(master1024Path)

  const masterBuf = fs.readFileSync(master1024Path)

  const macosMaster = await insetMacosPng(masterBuf, 1024)

  // Runtime / default icons. Dock icon keeps the same inset as the legacy macOS asset.
  await resizePng(masterBuf, 512, path.join(iconsDir, 'icon.png'))
  await sharp(macosMaster)
    .resize(512, 512)
    .png()
    .toFile(path.join(iconsDir, 'icon-macos.png'))
  console.log('wrote icons/icon-macos.png (512x512, inset)')

  // Linux hicolor set (electron-builder standard sizes)
  for (const size of [16, 32, 48, 64, 128, 256, 512]) {
    await resizePng(masterBuf, size, path.join(linuxIconsDir, `${size}x${size}.png`))
  }

  // Windows .ico (16–256 multi-size)
  const ico = png2icons.createICO(masterBuf, png2icons.BILINEAR, 0, true)
  if (!ico) throw new Error('Failed to create ICO')
  fs.writeFileSync(path.join(iconsDir, 'icon.ico'), ico)
  console.log('wrote icons/icon.ico')

  // macOS .icns (16–1024), same inset as icon-macos.png
  const icns = png2icons.createICNS(macosMaster, png2icons.BILINEAR, 0)
  if (!icns) throw new Error('Failed to create ICNS')
  fs.writeFileSync(path.join(iconsDir, 'icon.icns'), icns)
  console.log('wrote icons/icon.icns')

  // Also keep a build/icon.png for electron-builder auto-discovery
  ensureDir(path.join(root, 'build'))
  await resizePng(masterBuf, 1024, path.join(root, 'build', 'icon.png'))
  fs.copyFileSync(path.join(iconsDir, 'icon.ico'), path.join(root, 'build', 'icon.ico'))
  fs.copyFileSync(path.join(iconsDir, 'icon.icns'), path.join(root, 'build', 'icon.icns'))

  // AppX assets (https://www.electron.build/docs/appx)
  const appxSquares = [
    ['StoreLogo.png', 50],
    ['Square44x44Logo.png', 44],
    ['Square150x150Logo.png', 150],
    ['LargeTile.png', 310],
    ['Square310x310Logo.png', 310],
    ['FileAssociation.png', 150],
    ['logo.png', 512],
  ]
  for (const [name, size] of appxSquares) {
    await resizePng(masterBuf, size, path.join(appxDir, name))
  }
  await writeWideLogo(masterBuf, 310, 150, 140, path.join(appxDir, 'Wide310x150Logo.png'))

  // Square44 targetsize / altform variants used by existing project
  const targetSizes = [16, 24, 32, 48, 256]
  for (const size of targetSizes) {
    const base = path.join(appxDir, `Square44x44Logo.targetsize-${size}.png`)
    await resizePng(masterBuf, size, base)
    for (const suffix of ['_altform-unplated', '_altform-lightunplated']) {
      fs.copyFileSync(base, path.join(appxDir, `Square44x44Logo.targetsize-${size}${suffix}.png`))
      console.log(`wrote build/appx/Square44x44Logo.targetsize-${size}${suffix}.png`)
    }
  }
  // 44 altforms without targetsize-44 base name variants already present in repo
  const square44 = path.join(appxDir, 'Square44x44Logo.png')
  for (const suffix of ['_altform-unplated', '_altform-lightunplated']) {
    const out = path.join(appxDir, `Square44x44Logo.targetsize-44${suffix}.png`)
    fs.copyFileSync(square44, out)
    console.log(`wrote ${path.relative(root, out)}`)
  }

  // Cleanup intermediate master if desired — keep for quality reference
  console.log('done')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
