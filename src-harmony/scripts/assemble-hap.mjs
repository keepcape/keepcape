import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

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

run(node, [ohpm, 'install'])
run(node, [hvigor, 'assembleHap', '-p', 'product=default', '-p', 'buildMode=release', '--no-daemon'])

const outputDir = resolve(projectDir, 'entry/build/default/outputs/default')
const unsigned = resolve(outputDir, 'entry-default-unsigned.hap')
const signed = resolve(outputDir, 'entry-default-signed.hap')
if (!existsSync(unsigned)) {
  fail(`Unsigned HAP not found: ${unsigned}`)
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
  fail(`Signed HAP not found: ${signed}`)
}

const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
const version = typeof pkg.version === 'string' ? pkg.version.trim() : ''
if (!version) {
  fail('package.json version is missing')
}

const outDir = resolve(root, 'out')
mkdirSync(outDir, { recursive: true })
const target = resolve(outDir, `Keepcape-${version}.hap`)
copyFileSync(signed, target)
console.log(`Wrote ${target}`)
