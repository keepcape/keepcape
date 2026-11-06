/**
 * Generate Capacitor / Android / iOS icons and splash images from the Keepcape logo.
 * Source of truth: reader/public/logo.svg
 *
 * Usage (from src-capacitor):
 *   npm i -D --no-save sharp
 *   node scripts/generate-icons.mjs [path-to-source.svg|png]
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const capacitorDir = path.resolve(__dirname, '..')
const SOURCE = process.argv[2] || path.resolve(capacitorDir, '../public/logo.svg')
const GREEN = { r: 20, g: 174, b: 92, alpha: 1 }
const SPLASH_LIGHT = { r: 245, g: 245, b: 245, alpha: 1 }
const SPLASH_DARK = { r: 17, g: 17, b: 17, alpha: 1 }
const SPLASH_LOGO_RATIO = 0.2

const ensureDir = (dir) => fs.mkdirSync(dir, { recursive: true })

const writePng = async (input, size, outPath) => {
  ensureDir(path.dirname(outPath))
  await sharp(input)
    .resize(size, size, { fit: 'contain', background: GREEN })
    .png()
    .toFile(outPath)
  console.log(`wrote ${path.relative(capacitorDir, outPath)} (${size}x${size})`)
}

const writeWebp = async (input, size, outPath) => {
  ensureDir(path.dirname(outPath))
  await sharp(input)
    .resize(size, size, { fit: 'contain', background: GREEN })
    .webp({ quality: 92 })
    .toFile(outPath)
  console.log(`wrote ${path.relative(capacitorDir, outPath)} (${size}x${size})`)
}

const writeSplash = async (logo, { width, height, background }, outPath) => {
  ensureDir(path.dirname(outPath))
  const logoSize = Math.round(Math.min(width, height) * SPLASH_LOGO_RATIO)
  const logoPng = await sharp(logo)
    .resize(logoSize, logoSize, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer()
  await sharp({
    create: {
      width,
      height,
      channels: 4,
      background,
    },
  })
    .composite([
      {
        input: logoPng,
        left: Math.round((width - logoSize) / 2),
        top: Math.round((height - logoSize) / 2),
      },
    ])
    .png()
    .toFile(outPath)
  console.log(`wrote ${path.relative(capacitorDir, outPath)} (${width}x${height} splash)`)
}

const writeSolid = async (size, outPath) => {
  ensureDir(path.dirname(outPath))
  await sharp({
    create: {
      width: size,
      height: size,
      channels: 4,
      background: GREEN,
    },
  })
    .png()
    .toFile(outPath)
  console.log(`wrote ${path.relative(capacitorDir, outPath)} (${size}x${size} solid)`)
}

const main = async () => {
  if (!fs.existsSync(SOURCE)) {
    throw new Error(`Source logo not found: ${SOURCE}`)
  }

  const master = await sharp(SOURCE)
    .resize(1024, 1024, { fit: 'contain', background: GREEN })
    .png()
    .toBuffer()

  const webpDir = path.join(capacitorDir, 'icons')
  for (const size of [48, 72, 96, 128, 192, 256, 512]) {
    await writeWebp(master, size, path.join(webpDir, `icon-${size}.webp`))
  }

  await writePng(
    master,
    1024,
    path.join(capacitorDir, 'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png'),
  )

  const androidSizes = [
    ['ldpi', 36],
    ['mdpi', 48],
    ['hdpi', 72],
    ['xhdpi', 96],
    ['xxhdpi', 144],
    ['xxxhdpi', 192],
  ]
  const adaptiveSizes = [
    ['ldpi', 81],
    ['mdpi', 108],
    ['hdpi', 162],
    ['xhdpi', 216],
    ['xxhdpi', 324],
    ['xxxhdpi', 432],
  ]

  for (const [density, size] of androidSizes) {
    const dir = path.join(capacitorDir, `android/app/src/main/res/mipmap-${density}`)
    await writePng(master, size, path.join(dir, 'ic_launcher.png'))
    await writePng(master, size, path.join(dir, 'ic_launcher_round.png'))
  }

  for (const [density, size] of adaptiveSizes) {
    const dir = path.join(capacitorDir, `android/app/src/main/res/mipmap-${density}`)
    await writePng(master, size, path.join(dir, 'ic_launcher_foreground.png'))
    await writeSolid(size, path.join(dir, 'ic_launcher_background.png'))
  }

  const anydpi = path.join(capacitorDir, 'android/app/src/main/res/mipmap-anydpi-v26')
  const adaptiveXml = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@mipmap/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
</adaptive-icon>
`
  fs.writeFileSync(path.join(anydpi, 'ic_launcher.xml'), adaptiveXml)
  fs.writeFileSync(path.join(anydpi, 'ic_launcher_round.xml'), adaptiveXml)
  console.log('wrote mipmap-anydpi-v26 adaptive icons (no inset)')

  fs.writeFileSync(
    path.join(capacitorDir, 'android/app/src/main/res/values/ic_launcher_background.xml'),
    `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#14AE5C</color>
</resources>
`,
  )
  console.log('wrote values/ic_launcher_background.xml')

  const androidRes = path.join(capacitorDir, 'android/app/src/main/res')
  for (const name of fs.readdirSync(androidRes)) {
    if (/^drawable-(port|land)/.test(name)) {
      fs.rmSync(path.join(androidRes, name), { recursive: true, force: true })
      console.log(`removed ${name}`)
    }
  }

  await writeSplash(
    SOURCE,
    { width: 1280, height: 1920, background: SPLASH_LIGHT },
    path.join(androidRes, 'drawable/splash.png'),
  )
  await writeSplash(
    SOURCE,
    { width: 1280, height: 1920, background: SPLASH_DARK },
    path.join(androidRes, 'drawable-night/splash.png'),
  )

  const iosSplash = path.join(capacitorDir, 'ios/App/App/Assets.xcassets/Splash.imageset')
  const iosSplashSize = { width: 2732, height: 2732 }
  for (const scale of ['1x', '2x', '3x']) {
    await writeSplash(
      SOURCE,
      { ...iosSplashSize, background: SPLASH_LIGHT },
      path.join(iosSplash, `Default@${scale}~universal~anyany.png`),
    )
    await writeSplash(
      SOURCE,
      { ...iosSplashSize, background: SPLASH_DARK },
      path.join(iosSplash, `Default@${scale}~universal~anyany-dark.png`),
    )
  }

  console.log('done')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
