/**
 * @capacitor/assets writes adaptive-icon inset as 16.7%.
 * 16.7% rounds to a 1px gap on the right and bottom. 16.6% covers that gap
 * while keeping the artwork inside the adaptive-icon safe zone.
 *
 * Usage (from src-capacitor):
 *   node scripts/fix-launcher-inset.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const anydpiDir = path.resolve(__dirname, '../android/app/src/main/res/mipmap-anydpi-v26')
const files = ['ic_launcher.xml', 'ic_launcher_round.xml']

const adaptiveXml = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background>
        <inset android:drawable="@mipmap/ic_launcher_background" android:inset="16.6%" />
    </background>
    <foreground>
        <inset android:drawable="@mipmap/ic_launcher_foreground" android:inset="16.6%" />
    </foreground>
</adaptive-icon>
`

let changed = 0

for (const name of files) {
  const filePath = path.join(anydpiDir, name)
  if (!fs.existsSync(filePath)) {
    console.warn(`skip ${name}: file not found`)
    continue
  }

  const source = fs.readFileSync(filePath, 'utf8')
  if (source === adaptiveXml) {
    console.log(`${name}: already inset 16.6%`)
    continue
  }

  fs.writeFileSync(filePath, adaptiveXml)
  changed += 1
  console.log(`updated ${name}: inset 16.6%`)
}

if (changed === 0) {
  console.log('launcher inset already 16.6%')
}
