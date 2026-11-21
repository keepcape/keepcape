import fs from 'fs'
import path from 'path'
import { spawnSync } from 'child_process'
import { fileURLToPath } from 'url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

const parseProperties = (filePath) => {
  const props = {}
  for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const idx = trimmed.indexOf('=')
    if (idx === -1) continue
    props[trimmed.slice(0, idx).trim()] = trimmed.slice(idx + 1).trim()
  }
  return props
}

const localPropsPath = path.join(root, 'signing.properties')
if (!fs.existsSync(localPropsPath)) {
  console.error(
    'Missing signing.properties.\n' +
      'Copy signing.properties.example to signing.properties and set TAURI_SIGNING_PROPERTIES\n' +
      'to the absolute path of your external secrets file.',
  )
  process.exit(1)
}

const localProps = parseProperties(localPropsPath)
const propsPath = localProps.TAURI_SIGNING_PROPERTIES
  ? path.resolve(localProps.TAURI_SIGNING_PROPERTIES)
  : localPropsPath

if (!fs.existsSync(propsPath)) {
  console.error(`Updater signing properties file not found: ${propsPath}`)
  process.exit(1)
}

const props = parseProperties(propsPath)
for (const key of ['keyFile', 'keyPassword']) {
  if (!props[key]) {
    console.error(`Updater signing properties are missing "${key}" (${propsPath})`)
    process.exit(1)
  }
}

const keyFile = path.isAbsolute(props.keyFile)
  ? props.keyFile
  : path.resolve(path.dirname(propsPath), props.keyFile)

if (!fs.existsSync(keyFile)) {
  console.error(`Updater private key not found: ${keyFile}`)
  process.exit(1)
}

const args = process.argv.slice(2)
if (args.length === 0) {
  console.error('Usage: node scripts/tauri-signing-env.js <command> [args...]')
  process.exit(1)
}

console.log(`Using updater signing key: ${keyFile}`)

const cargoBinary = process.platform === 'win32' ? 'cargo.exe' : 'cargo'
const home = process.env.HOME || process.env.USERPROFILE || ''
const cargoBin = path.join(home, '.cargo', 'bin')
const pathKey = Object.keys(process.env).find((key) => key.toLowerCase() === 'path') ?? 'PATH'
const currentPath = process.env[pathKey] ?? ''
const cargoOnPath = currentPath
  .split(path.delimiter)
  .filter(Boolean)
  .some((entry) => fs.existsSync(path.join(entry, cargoBinary)))
const commandPath =
  cargoOnPath || !fs.existsSync(path.join(cargoBin, cargoBinary))
    ? currentPath
    : `${cargoBin}${path.delimiter}${currentPath}`

const result = spawnSync(args[0], args.slice(1), {
  stdio: 'inherit',
  cwd: root,
  shell: true,
  env: {
    ...process.env,
    [pathKey]: commandPath,
    TAURI_SIGNING_PRIVATE_KEY: keyFile,
    TAURI_SIGNING_PRIVATE_KEY_PASSWORD: props.keyPassword,
  },
})
process.exit(result.status ?? 1)
