/**
 * Build a universal Mac App Store package.
 *
 *   node scripts/mas-bundle.js
 *   node scripts/mas-bundle.js --dev
 *
 * Store builds use the distribution profile and the identities in mas.properties.
 * --dev embeds the development profile and signs with the Apple Development
 * certificate inside it, so the app can be launched on a provisioned Mac.
 * See mas.properties.example.
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const isDev = process.argv.includes('--dev')
const developmentProfile = '../../keys/macos/keepcape_macos_development.provisionprofile'

const fail = (message) => {
  console.error(message)
  process.exit(1)
}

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

const run = (command, args, env = process.env) => {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', env })
  if (result.error) {
    fail(result.error.message)
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1)
  }
}

const output = (command, args, input) => {
  const result = spawnSync(command, args, { cwd: root, encoding: 'utf8', input })
  if (result.error) {
    fail(result.error.message)
  }
  if (result.status !== 0) {
    fail(result.stderr?.trim() || `${command} failed`)
  }
  return result.stdout
}

const certificateCommonNames = (profilePath) => {
  const plist = output('security', ['cms', '-D', '-i', profilePath])
  const certificatesSection = plist.match(/<key>DeveloperCertificates<\/key>\s*<array>([\s\S]*?)<\/array>/)
  const certificates = [...(certificatesSection?.[1] ?? '').matchAll(/<data>([\s\S]*?)<\/data>/g)].map((match) =>
    Buffer.from(match[1].replace(/\s+/g, ''), 'base64'),
  )
  return certificates.flatMap((der) => {
    const subject = output(
      'openssl',
      ['x509', '-inform', 'DER', '-noout', '-subject', '-nameopt', 'sep_multiline,sname,-esc_msb,utf8'],
      der,
    )
    const commonName = subject
      .split('\n')
      .map((line) => line.trim())
      .find((line) => line.startsWith('CN='))
      ?.slice(3)
    return commonName ? [commonName] : []
  })
}

const developmentIdentity = () => {
  const profilePath = path.resolve(root, developmentProfile)
  if (!fs.existsSync(profilePath)) {
    fail(
      `Development provisioning profile not found: ${profilePath}\n` +
        'A --dev build does not fall back to the Mac App Store distribution certificate.',
    )
  }
  const names = certificateCommonNames(profilePath)
  if (names.length === 0) {
    fail(`No signing certificate found in ${profilePath}`)
  }
  const identities = output('security', ['find-identity', '-v', '-p', 'codesigning'])
  const identity = names
    .map((name) => identities.split('\n').find((line) => line.includes(`"${name}"`)))
    .find(Boolean)
    ?.match(/\b([0-9A-F]{40})\b/)?.[1]
  if (!identity) {
    fail(
      'Development certificate from the provisioning profile is not in the keychain:\n' +
        names.map((name) => `  ${name}`).join('\n') +
        '\nA --dev build does not fall back to the Mac App Store distribution certificate.',
    )
  }
  // codesign looks up a common name with the process locale. A non-ASCII name
  // is decoded as MacRoman and then reported as "no identity found". The
  // certificate SHA-1 is ASCII and selects the same identity.
  return identity
}

const loadSigning = () => {
  const localPath = path.join(root, 'mas.properties')
  if (!fs.existsSync(localPath)) {
    fail(
      'Missing mas.properties.\n' +
        'Copy mas.properties.example to mas.properties and set TAURI_MAS_PROPERTIES\n' +
        'to the absolute path of your external secrets file.',
    )
  }
  const local = parseProperties(localPath)
  const propsPath = local.TAURI_MAS_PROPERTIES ? path.resolve(local.TAURI_MAS_PROPERTIES) : localPath
  if (!fs.existsSync(propsPath)) {
    fail(`Mac App Store signing properties file not found: ${propsPath}`)
  }
  const props = propsPath === localPath ? local : parseProperties(propsPath)
  const signingIdentity = props.signingIdentity?.trim()
  const installerIdentity = props.installerIdentity?.trim()
  if (!signingIdentity || !installerIdentity) {
    fail('mas signing properties must set signingIdentity and installerIdentity')
  }
  return { signingIdentity, installerIdentity }
}

const signing = loadSigning()
const signingIdentity = isDev ? developmentIdentity() : signing.signingIdentity
const configuredProductName = JSON.parse(fs.readFileSync(path.join(root, 'tauri.conf.json'), 'utf8')).productName
const productName = isDev ? `${configuredProductName}-dev` : configuredProductName
run(process.execPath, [path.join(root, 'scripts/sync-version.mjs')])
run('rustup', ['target', 'add', 'aarch64-apple-darwin', 'x86_64-apple-darwin'])

const signingConfig = path.join(os.tmpdir(), `keepcape-mas-signing-${process.pid}.json`)
const overlay = {
  bundle: {
    macOS: {
      signingIdentity,
    },
  },
}
if (isDev) {
  overlay.productName = productName
  overlay.bundle.macOS.files = {
    'embedded.provisionprofile': path.resolve(root, developmentProfile),
  }
}
fs.writeFileSync(signingConfig, JSON.stringify(overlay))

try {
  const macos13 = '-C link-arg=-mmacosx-version-min=13.0'
  const rustflags = (current) => [current, macos13].filter(Boolean).join(' ')
  run('npx', [
    'tauri',
    'build',
    '--features',
    'mas',
    '--bundles',
    'app',
    '--target',
    'universal-apple-darwin',
    '--config',
    'tauri.mas.conf.json',
    '--config',
    signingConfig,
  ], {
    ...process.env,
    APPLE_SIGNING_IDENTITY: signingIdentity,
    MACOSX_DEPLOYMENT_TARGET: '13.0',
    CARGO_TARGET_AARCH64_APPLE_DARWIN_RUSTFLAGS: rustflags(process.env.CARGO_TARGET_AARCH64_APPLE_DARWIN_RUSTFLAGS),
    CARGO_TARGET_X86_64_APPLE_DARWIN_RUSTFLAGS: rustflags(process.env.CARGO_TARGET_X86_64_APPLE_DARWIN_RUSTFLAGS),
  })
} finally {
  fs.rmSync(signingConfig, { force: true })
}

const appPath = path.join(
  root,
  'target',
  'universal-apple-darwin',
  'release',
  'bundle',
  'macos',
  `${productName}.app`,
)
if (!fs.existsSync(appPath)) {
  fail(`Universal app was not produced: ${appPath}`)
}

const pkgPath = path.join(path.dirname(appPath), `${productName}.pkg`)
run('productbuild', [
  '--component',
  appPath,
  '/Applications',
  pkgPath,
  '--sign',
  signing.installerIdentity,
])
console.log(`Mac App Store package: ${pkgPath}`)
