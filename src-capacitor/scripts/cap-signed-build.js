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

const localPropsPath = path.join(root, 'keystore.properties')
if (!fs.existsSync(localPropsPath)) {
  console.error(
    'Missing keystore.properties.\n' +
      'Copy keystore.properties.example to keystore.properties and set ANDROID_KEYSTORE_PROPERTIES\n' +
      'to the absolute path of your external secrets file.'
  )
  process.exit(1)
}

const localProps = parseProperties(localPropsPath)
const propsPath = localProps.ANDROID_KEYSTORE_PROPERTIES
  ? path.resolve(localProps.ANDROID_KEYSTORE_PROPERTIES)
  : localPropsPath

if (!fs.existsSync(propsPath)) {
  console.error(`Keystore properties file not found: ${propsPath}`)
  process.exit(1)
}

const props = parseProperties(propsPath)
const required = ['storeFile', 'storePassword', 'keyAlias', 'keyPassword']
for (const key of required) {
  if (!props[key]) {
    console.error(`keystore.properties is missing "${key}" (${propsPath})`)
    process.exit(1)
  }
}

const storeFile = path.isAbsolute(props.storeFile)
  ? props.storeFile
  : path.resolve(path.dirname(propsPath), props.storeFile)

if (!fs.existsSync(storeFile)) {
  console.error(`Keystore file not found: ${storeFile}`)
  process.exit(1)
}

console.log(`Using project keystore: ${storeFile}`)

const releaseType = (process.argv[2] || 'APK').toUpperCase()
if (releaseType !== 'APK' && releaseType !== 'AAB') {
  console.error('Usage: node scripts/cap-signed-build.js [APK|AAB]')
  process.exit(1)
}

const args = [
  'cap',
  'build',
  '--keystorepath',
  storeFile,
  '--keystorepass',
  props.storePassword,
  '--keystorealias',
  props.keyAlias,
  '--keystorealiaspass',
  props.keyPassword,
  '--androidreleasetype',
  releaseType,
]

if (releaseType === 'APK') {
  args.push('--signing-type', 'apksigner')
}
args.push('android')

const result = spawnSync('npx', args, { stdio: 'inherit', cwd: root, shell: true })
if (result.status !== 0) {
  process.exit(result.status ?? 1)
}

const ext = releaseType === 'AAB' ? 'aab' : 'apk'
const outputDir =
  releaseType === 'AAB'
    ? path.join(root, 'android', 'app', 'build', 'outputs', 'bundle', 'release')
    : path.join(root, 'android', 'app', 'build', 'outputs', 'apk', 'release')
const signedPath = path.join(outputDir, `app-release-signed.${ext}`)
if (!fs.existsSync(signedPath)) {
  console.error(`Signed ${ext.toUpperCase()} not found: ${signedPath}`)
  process.exit(1)
}

const readerPkg = JSON.parse(fs.readFileSync(path.join(root, '..', 'package.json'), 'utf8'))
const capacitorPkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const version = readerPkg.version
const productName = capacitorPkg.productName || 'Keepcape'
if (!version) {
  console.error('reader/package.json is missing version')
  process.exit(1)
}

const targetPath = path.join(outputDir, `${productName}-${version}.${ext}`)
if (fs.existsSync(targetPath)) {
  fs.unlinkSync(targetPath)
}
fs.renameSync(signedPath, targetPath)
console.log(`Renamed signed ${ext.toUpperCase()} to ${targetPath}`)
