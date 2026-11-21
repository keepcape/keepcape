import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const bundleDir = path.join(root, 'target', 'release', 'bundle')

const updaterKinds = [
  { suffix: '.app.tar.gz.sig', target: 'darwin' },
  { suffix: '.AppImage.tar.gz.sig', target: 'linux' },
  { suffix: '.msi.zip.sig', target: 'windows' },
  { suffix: '.nsis.zip.sig', target: 'windows' },
  { suffix: '.AppImage.sig', target: 'linux' },
  { suffix: '.msi.sig', target: 'windows' },
  { suffix: '.exe.sig', target: 'windows' },
]

const fail = (message) => {
  console.error(message)
  process.exit(1)
}

const listBundleFiles = (dir) => {
  if (!fs.existsSync(dir)) return []
  const files = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isFile()) {
      files.push(full)
      continue
    }
    if (!entry.isDirectory() || entry.name.endsWith('.app')) continue
    for (const child of fs.readdirSync(full, { withFileTypes: true })) {
      if (child.isFile()) files.push(path.join(full, child.name))
    }
  }
  return files
}

const archFromFilename = (name) => {
  const token = name.toLowerCase()
  if (/(^|[^a-z0-9])(aarch64|arm64)([^a-z0-9]|$)/.test(token)) return 'aarch64'
  if (/(^|[^a-z0-9])(x86_64|amd64|x64)([^a-z0-9]|$)/.test(token)) return 'x86_64'
  if (/(^|[^a-z0-9])(i686|i386|x86)([^a-z0-9]|$)/.test(token)) return 'i686'
  return null
}

const hostArch = () => {
  switch (process.arch) {
    case 'x64':
      return 'x86_64'
    case 'arm64':
      return 'aarch64'
    case 'ia32':
      return 'i686'
    case 'arm':
      return 'armv7'
    default:
      return null
  }
}

const signaturePayload = (sigPath) => {
  const raw = fs.readFileSync(sigPath, 'utf8').trim()
  if (raw.startsWith('untrusted comment:')) {
    return {
      signature: Buffer.from(raw, 'utf8').toString('base64'),
      decoded: raw,
    }
  }
  const decoded = Buffer.from(raw, 'base64').toString('utf8')
  if (!decoded.includes('trusted comment:')) {
    fail(`Updater signature is not a Tauri .sig file: ${sigPath}`)
  }
  return { signature: raw, decoded }
}

const signedMeta = (decoded) => {
  const trusted = decoded.split(/\r?\n/).find((line) => line.startsWith('trusted comment:')) ?? ''
  return {
    version: trusted.match(/\bversion:([0-9A-Za-z.+-]+)/)?.[1] ?? '',
    timestamp: trusted.match(/\btimestamp:(\d+)/)?.[1] ?? '',
  }
}

const expectedPlatforms = [
  'windows-x86_64',
  'windows-aarch64',
  'darwin-x86_64',
  'darwin-aarch64',
]

const isFatMacApp = (appDir) => {
  const macosDir = path.join(appDir, 'Contents', 'MacOS')
  if (!fs.existsSync(macosDir)) return false
  const executable = fs.readdirSync(macosDir).find((name) => {
    const full = path.join(macosDir, name)
    return fs.statSync(full).isFile()
  })
  if (!executable) return false
  const header = Buffer.alloc(4)
  const file = fs.openSync(path.join(macosDir, executable), 'r')
  try {
    fs.readSync(file, header, 0, 4, 0)
  } finally {
    fs.closeSync(file)
  }
  const magic = header.readUInt32BE(0)
  return magic === 0xcafebabe || magic === 0xbebafeca
}

const config = JSON.parse(fs.readFileSync(path.join(root, 'tauri.conf.json'), 'utf8'))
const endpoint = config.plugins?.updater?.endpoints?.[0]
if (typeof endpoint !== 'string' || endpoint.length === 0) {
  fail('tauri.conf.json is missing plugins.updater.endpoints')
}

const artifacts = []
for (const filePath of listBundleFiles(bundleDir)) {
  const name = path.basename(filePath)
  const kind = updaterKinds.find((item) => name.endsWith(item.suffix))
  if (!kind || kind.target === 'linux') continue
  const artifactPath = filePath.slice(0, -'.sig'.length)
  if (!fs.existsSync(artifactPath)) {
    fail(`Updater signature has no artifact beside it: ${filePath}`)
  }
  const arch = archFromFilename(path.basename(artifactPath)) ?? hostArch()
  if (!arch) {
    fail(`Could not determine the architecture for ${path.basename(artifactPath)}`)
  }
  const payload = signaturePayload(filePath)
  const signed = signedMeta(payload.decoded)
  const appDir = artifactPath.endsWith('.app.tar.gz')
    ? artifactPath.slice(0, -'.tar.gz'.length)
    : ''
  const platformsForArtifact = kind.target === 'darwin' && appDir && isFatMacApp(appDir)
    ? ['darwin-x86_64', 'darwin-aarch64']
    : [`${kind.target}-${arch}`]
  for (const platform of platformsForArtifact) {
    artifacts.push({
      platform,
      artifactName: path.basename(artifactPath),
      signature: payload.signature,
      version: signed.version,
      timestamp: signed.timestamp,
    })
  }
}

if (artifacts.length === 0) {
  console.log('No updater signature. Leaving latest.json unchanged.')
  process.exit(0)
}

const version = artifacts.find((artifact) => artifact.version)?.version || config.version
if (typeof version !== 'string' || version.length === 0) {
  fail('Could not determine the updater version from the signature or tauri.conf.json')
}
const mismatched = artifacts.find((artifact) => artifact.version && artifact.version !== version)
if (mismatched) {
  fail(`Updater artifacts were signed for different versions (${version} and ${mismatched.version})`)
}

const outputPath = path.join(bundleDir, 'latest.json')
let previousPlatforms = {}
if (fs.existsSync(outputPath)) {
  const previous = JSON.parse(fs.readFileSync(outputPath, 'utf8'))
  if (previous.version === version && previous.platforms && typeof previous.platforms === 'object') {
    previousPlatforms = previous.platforms
  }
}

const platforms = Object.fromEntries(
  Object.entries(previousPlatforms).filter(([platform]) => !platform.startsWith('linux-')),
)
const builtPlatforms = new Set()
for (const artifact of artifacts) {
  if (builtPlatforms.has(artifact.platform)) {
    fail(`More than one updater artifact for ${artifact.platform}`)
  }
  builtPlatforms.add(artifact.platform)
  const artifactUrl = new URL(endpoint)
  artifactUrl.pathname = artifactUrl.pathname.replace(/[^/]*$/, encodeURIComponent(artifact.artifactName))
  platforms[artifact.platform] = {
    signature: artifact.signature,
    url: artifactUrl.href,
  }
}

const timestamp = artifacts.map((artifact) => Number(artifact.timestamp)).filter((value) => value > 0).sort((a, b) => b - a)[0]
const manifest = {
  version,
  notes: '',
  pub_date: timestamp ? new Date(timestamp * 1000).toISOString() : new Date().toISOString(),
  platforms,
}

const body = `${JSON.stringify(manifest, null, 2)}\n`
fs.writeFileSync(outputPath, body)
console.log(`updater manifest: ${path.relative(root, outputPath)}`)
console.log(`platforms: ${Object.keys(platforms).join(', ')}`)
const missing = expectedPlatforms.filter((platform) => !platforms[platform])
if (missing.length > 0) {
  console.log(`still missing: ${missing.join(', ')}`)
}
