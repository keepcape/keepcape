import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { inflateRawSync } from 'node:zlib'
import { syncHarmonyVersion } from './sync-version.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const projectDir = resolve(root, 'harmony')
const propertiesPath = resolve(projectDir, 'local.properties')

const unescapeProperty = (value) => value.replace(/\\:/g, ':').replace(/\\\\/g, '\\').trim()

const readProperties = (file) => {
  const map = new Map()
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) {
      continue
    }
    const separator = trimmed.indexOf('=')
    if (separator < 0) {
      continue
    }
    map.set(trimmed.slice(0, separator).trim(), unescapeProperty(trimmed.slice(separator + 1)))
  }
  return map
}

const fail = (message) => {
  console.error(message)
  process.exit(1)
}

const resolveSigningFile = (baseDir, value) => resolve(baseDir, value)

const readZipEntry = (data, entryName) => {
  const eocd = data.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  if (eocd < 0) {
    fail('ZIP end record not found')
  }
  const entryCount = data.readUInt16LE(eocd + 10)
  let offset = data.readUInt32LE(eocd + 16)
  for (let index = 0; index < entryCount; index += 1) {
    if (data.readUInt32LE(offset) !== 0x02014b50) {
      fail('ZIP central directory is invalid')
    }
    const method = data.readUInt16LE(offset + 10)
    const compressedSize = data.readUInt32LE(offset + 20)
    const nameLength = data.readUInt16LE(offset + 28)
    const extraLength = data.readUInt16LE(offset + 30)
    const commentLength = data.readUInt16LE(offset + 32)
    const localOffset = data.readUInt32LE(offset + 42)
    const name = data.subarray(offset + 46, offset + 46 + nameLength).toString('utf8')
    if (name === entryName) {
      const localNameLength = data.readUInt16LE(localOffset + 26)
      const localExtraLength = data.readUInt16LE(localOffset + 28)
      const start = localOffset + 30 + localNameLength + localExtraLength
      const compressed = data.subarray(start, start + compressedSize)
      if (method === 0) {
        return compressed
      }
      if (method === 8) {
        return inflateRawSync(compressed)
      }
      fail(`Unsupported ZIP method ${method} for ${entryName}`)
    }
    offset += 46 + nameLength + extraLength + commentLength
  }
  return undefined
}

const listZipEntries = (data) => {
  const eocd = data.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  if (eocd < 0) {
    fail('ZIP end record not found')
  }
  const entryCount = data.readUInt16LE(eocd + 10)
  let offset = data.readUInt32LE(eocd + 16)
  const names = []
  for (let index = 0; index < entryCount; index += 1) {
    if (data.readUInt32LE(offset) !== 0x02014b50) {
      fail('ZIP central directory is invalid')
    }
    const nameLength = data.readUInt16LE(offset + 28)
    const extraLength = data.readUInt16LE(offset + 30)
    const commentLength = data.readUInt16LE(offset + 32)
    names.push(data.subarray(offset + 46, offset + 46 + nameLength).toString('utf8'))
    offset += 46 + nameLength + extraLength + commentLength
  }
  return names
}

const loadSigning = () => {
  const pointerPath = resolve(root, 'signing.properties')
  if (!existsSync(pointerPath)) {
    fail(
      'Missing signing.properties.\n' +
        'Copy signing.properties.example to signing.properties and set HARMONY_SIGNING_PROPERTIES\n' +
        'to the absolute path of your external secrets file.',
    )
  }

  const pointer = readProperties(pointerPath)
  const signingPath = pointer.get('HARMONY_SIGNING_PROPERTIES')
  if (!signingPath) {
    fail(`HARMONY_SIGNING_PROPERTIES is missing from ${pointerPath}`)
  }

  const resolvedSigningPath = resolve(signingPath)
  if (!existsSync(resolvedSigningPath)) {
    fail(`Harmony signing properties file not found: ${resolvedSigningPath}`)
  }

  const signing = readProperties(resolvedSigningPath)
  const required = ['storeFile', 'storePassword', 'keyAlias', 'keyPassword', 'certPath', 'profile', 'signAlg']
  for (const key of required) {
    if (!signing.get(key)) {
      fail(`Harmony signing properties are missing "${key}" (${resolvedSigningPath})`)
    }
  }

  const signingDir = dirname(resolvedSigningPath)
  const storeFile = resolveSigningFile(signingDir, signing.get('storeFile'))
  const certPath = resolveSigningFile(signingDir, signing.get('certPath'))
  const profile = resolveSigningFile(signingDir, signing.get('profile'))
  for (const file of [storeFile, certPath, profile]) {
    if (!existsSync(file)) {
      fail(`Harmony signing file not found: ${file}`)
    }
  }

  const profileText = readFileSync(profile).toString('latin1').replace(/\s+/g, '')
  if (!profileText.includes('"type":"release"') || !profileText.includes('"app-distribution-type":"app_gallery"')) {
    fail(`Harmony profile is not an AppGallery release profile: ${profile}`)
  }

  return {
    storeFile,
    storePassword: signing.get('storePassword'),
    keyAlias: signing.get('keyAlias'),
    keyPassword: signing.get('keyPassword'),
    certPath,
    profile,
    signAlg: signing.get('signAlg'),
  }
}

if (!existsSync(propertiesPath)) {
  fail('Missing harmony/local.properties')
}

const properties = readProperties(propertiesPath)
const nodeDir = properties.get('nodejs.dir')
if (!nodeDir) {
  fail('nodejs.dir is missing from harmony/local.properties')
}

const sdkDir = properties.get('sdk.dir')
if (!sdkDir) {
  fail('sdk.dir is missing from harmony/local.properties')
}

const toolsDir = dirname(nodeDir)
const studioDir = dirname(toolsDir)
const node = resolve(nodeDir, 'node.exe')
const ohpm = resolve(toolsDir, 'ohpm/bin/pm-cli.js')
const hvigor = resolve(toolsDir, 'hvigor/bin/hvigorw.js')
const java = resolve(studioDir, 'jbr/bin/java.exe')
const signTool = resolve(sdkDir, 'default/openharmony/toolchains/lib/hap-sign-tool.jar')
if (!existsSync(node) || !existsSync(ohpm) || !existsSync(hvigor)) {
  fail(`DevEco tools not found next to ${nodeDir}`)
}
if (!existsSync(java) || !existsSync(signTool)) {
  fail(`Harmony sign tool not found under ${sdkDir}`)
}

const signing = loadSigning()
console.log(`Using Harmony keystore: ${signing.storeFile}`)

const env = {
  ...process.env,
  NODE_HOME: nodeDir,
  DEVECO_SDK_HOME: sdkDir,
  PATH: `${nodeDir};${process.env.PATH ?? ''}`,
}

const run = (executable, args) => {
  const result = spawnSync(executable, args, {
    cwd: projectDir,
    env,
    stdio: 'inherit',
  })
  if (result.status !== 0) {
    process.exit(result.status ?? 1)
  }
}

const synced = syncHarmonyVersion()
run(node, [ohpm, 'install'])
run(node, [hvigor, 'assembleApp', '-p', 'product=default', '-p', 'buildMode=release', '--no-daemon'])

const outputDir = resolve(projectDir, 'build/outputs/default')
if (!existsSync(outputDir)) {
  fail(`App output directory not found: ${outputDir}`)
}
const unsignedApps = readdirSync(outputDir).filter((name) => name.endsWith('-unsigned.app'))
if (unsignedApps.length !== 1) {
  fail(`Expected one unsigned APP in ${outputDir}, found: ${unsignedApps.join(', ') || '(none)'}`)
}

const unsigned = resolve(outputDir, unsignedApps[0])
const signed = resolve(outputDir, unsignedApps[0].replace(/-unsigned\.app$/, '-signed.app'))
const appBytes = readFileSync(unsigned)
const hapName = listZipEntries(appBytes).find((name) => name.endsWith('.hap'))
if (!hapName) {
  fail(`Unsigned APP does not contain a HAP: ${unsigned}`)
}
const hapBytes = readZipEntry(appBytes, hapName)
if (!hapBytes) {
  fail(`Unable to read ${hapName} from ${unsigned}`)
}
const manifestBytes = readZipEntry(hapBytes, 'module.json')
if (!manifestBytes) {
  fail(`module.json not found in ${hapName}`)
}
const manifest = JSON.parse(manifestBytes.toString('utf8'))
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
if (manifest.app?.bundleName !== pkg.packageName) {
  fail(`APP bundle name is ${manifest.app?.bundleName}, expected ${pkg.packageName}`)
}
if (manifest.app?.buildMode !== 'release' || manifest.app?.debug !== false) {
  fail(`APP is not a release build (buildMode=${manifest.app?.buildMode}, debug=${manifest.app?.debug})`)
}
if (manifest.app?.versionName !== synced.version || manifest.app?.versionCode !== synced.versionCode) {
  fail(
    `APP version is ${manifest.app?.versionName} (${manifest.app?.versionCode}), expected ${synced.version} (${synced.versionCode})`,
  )
}

run(java, [
  '-jar',
  signTool,
  'sign-app',
  '-mode',
  'localSign',
  '-keystoreFile',
  signing.storeFile,
  '-keystorePwd',
  signing.storePassword,
  '-keyAlias',
  signing.keyAlias,
  '-keyPwd',
  signing.keyPassword,
  '-signAlg',
  signing.signAlg,
  '-profileFile',
  signing.profile,
  '-appCertFile',
  signing.certPath,
  '-inFile',
  unsigned,
  '-outFile',
  signed,
])

if (!existsSync(signed)) {
  fail(`Signed APP not found: ${signed}`)
}

const outDir = resolve(root, 'out')
mkdirSync(outDir, { recursive: true })
const target = resolve(outDir, `Keepcape-${synced.version}.app`)
copyFileSync(signed, target)
console.log(`Wrote ${target}`)
