/**
 * Pack Keepcape as Microsoft Store MSIX packages.
 *
 *   npm run tauri:msix
 *   node scripts/pack-msix.mjs x64
 *   node scripts/pack-msix.mjs arm64
 *   node scripts/pack-msix.mjs --no-build
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { recordBundleBuilt } from './bundle-built.js'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const storePublisher = 'CN=D80A48F8-B6CC-4888-B854-15E57F32316A'
const targets = new Map([
  ['x64', 'x86_64-pc-windows-msvc'],
  ['arm64', 'aarch64-pc-windows-msvc'],
])
const requiredImages = [
  'StoreLogo.png',
  'Square44x44Logo.png',
  'Square44x44Logo.targetsize-32_altform-unplated.png',
  'Square71x71Logo.png',
  'Square150x150Logo.png',
  'Wide310x150Logo.png',
  'Square310x310Logo.png',
  'FileAssociation.png',
]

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

const storeVersion = (version) => {
  const parts = version.split('.')
  if (parts.length < 3 || parts.length > 4 || parts.some((part) => !/^\d+$/.test(part))) {
    fail(`Version must be major.minor.patch[.0], got "${version}"`)
  }
  const quad = parts.length === 3 ? [...parts, '0'] : parts
  if (quad[3] !== '0') {
    fail(`Microsoft Store package revision must be 0, got "${version}"`)
  }
  return quad.join('.')
}

const loadCertificate = () => {
  const localPath = path.join(root, 'msix.properties')
  if (!fs.existsSync(localPath)) {
    fail(
      'Missing msix.properties.\n' +
        'Copy msix.properties.example to msix.properties and set TAURI_MSIX_PROPERTIES\n' +
        'to the absolute path of your external secrets file.',
    )
  }
  const local = parseProperties(localPath)
  const propsPath = local.TAURI_MSIX_PROPERTIES
    ? path.resolve(local.TAURI_MSIX_PROPERTIES)
    : localPath
  if (!fs.existsSync(propsPath)) {
    fail(`MSIX signing properties file not found: ${propsPath}`)
  }
  const props = propsPath === localPath ? local : parseProperties(propsPath)
  if (!props.certificate) {
    fail(`MSIX signing properties are missing "certificate" (${propsPath})`)
  }
  if (!props.password) {
    fail(`MSIX signing properties are missing "password" (${propsPath})`)
  }
  const certificate = path.isAbsolute(props.certificate)
    ? props.certificate
    : path.resolve(path.dirname(propsPath), props.certificate)
  if (!fs.existsSync(certificate)) {
    fail(`MSIX certificate not found: ${certificate}`)
  }
  return { certificate, password: props.password }
}

const certificateSubject = (certificate, password) => {
  const script = [
    '$pwd = ConvertTo-SecureString -String $env:MSIX_PFX_PASSWORD -Force -AsPlainText',
    '$cert = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2($env:MSIX_PFX_PATH, $pwd)',
    '[Console]::Out.Write($cert.Subject)',
  ].join('; ')
  const result = spawnSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', script],
    {
      encoding: 'utf8',
      env: {
        ...process.env,
        MSIX_PFX_PATH: certificate,
        MSIX_PFX_PASSWORD: password,
      },
    },
  )
  if (result.status !== 0) {
    fail((result.stderr || '').trim() || 'Failed to read the MSIX certificate subject')
  }
  return (result.stdout || '').trim()
}

const windowsKitRoots = () => {
  const roots = []
  const queries = [
    ['HKLM\\SOFTWARE\\Microsoft\\Windows Kits\\Installed Roots', 'KitsRoot10'],
    ['HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows Kits\\Installed Roots', 'KitsRoot10'],
  ]
  for (const [key, name] of queries) {
    const result = spawnSync('reg', ['query', key, '/v', name], { encoding: 'utf8' })
    if (result.status !== 0) continue
    const match = result.stdout.match(/KitsRoot10\s+REG_\w+\s+(.+)/)
    if (match?.[1]) roots.push(match[1].trim())
  }
  for (const programFiles of [process.env['ProgramFiles(x86)'], process.env.ProgramFiles]) {
    if (programFiles) roots.push(path.join(programFiles, 'Windows Kits', '10'))
  }
  return [...new Set(roots)]
}

const findSdkTool = (fileName) => {
  const where = spawnSync('where.exe', [fileName], { encoding: 'utf8' })
  if (where.status === 0) {
    const first = where.stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line && fs.existsSync(line))
    if (first) return first
  }
  let best = null
  for (const kitRoot of windowsKitRoots()) {
    const bin = path.join(kitRoot, 'bin')
    if (!fs.existsSync(bin)) continue
    for (const version of fs.readdirSync(bin)) {
      const candidate = path.join(bin, version, 'x64', fileName)
      if (!fs.existsSync(candidate)) continue
      if (!best || version.localeCompare(best.version, undefined, { numeric: true }) > 0) {
        best = { version, candidate }
      }
    }
  }
  return best?.candidate ?? null
}

const findClangBin = () => {
  const candidates = []
  const where = spawnSync('where.exe', ['clang-cl.exe'], { encoding: 'utf8' })
  if (where.status === 0) {
    for (const line of where.stdout.split(/\r?\n/)) {
      const clangCl = line.trim()
      if (clangCl) candidates.push(path.dirname(clangCl))
    }
  }
  const programFilesX86 = process.env['ProgramFiles(x86)']
  const vswhere = programFilesX86
    ? path.join(programFilesX86, 'Microsoft Visual Studio', 'Installer', 'vswhere.exe')
    : null
  if (vswhere && fs.existsSync(vswhere)) {
    const result = spawnSync(
      vswhere,
      ['-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Llvm.Clang', '-property', 'installationPath'],
      { encoding: 'utf8' },
    )
    const installPath = result.status === 0 ? result.stdout.trim() : ''
    if (installPath) {
      candidates.push(path.join(installPath, 'VC', 'Tools', 'Llvm', 'x64', 'bin'))
      candidates.push(path.join(installPath, 'VC', 'Tools', 'Llvm', 'bin'))
    }
  }
  for (const programFiles of [process.env.ProgramFiles, programFilesX86]) {
    if (programFiles) candidates.push(path.join(programFiles, 'LLVM', 'bin'))
  }
  if (process.env.USERPROFILE) {
    candidates.push(path.join(process.env.USERPROFILE, 'scoop', 'apps', 'llvm', 'current', 'bin'))
  }
  if (process.env.LOCALAPPDATA) {
    candidates.push(path.join(process.env.LOCALAPPDATA, 'llvm', 'bin'))
  }
  return (
    candidates.find(
      (dir) => fs.existsSync(path.join(dir, 'clang-cl.exe')) && fs.existsSync(path.join(dir, 'clang.exe')),
    ) ?? null
  )
}

const arm64BuildEnv = () => {
  const clangBin = findClangBin()
  if (!clangBin) {
    fail(
      'Windows ARM64 builds need clang-cl.\n' +
        'Install LLVM so clang.exe and clang-cl.exe are available, for example: scoop install llvm\n' +
        'Or install the Visual Studio component "C++ Clang Compiler for Windows", then run this command again.',
    )
  }
  const clangCl = path.join(clangBin, 'clang-cl.exe')
  console.log(`Using clang-cl for ARM64: ${clangCl}`)
  return {
    ...process.env,
    PATH: `${clangBin}${path.delimiter}${process.env.PATH ?? ''}`,
    'CC_aarch64-pc-windows-msvc': clangCl,
    CC_aarch64_pc_windows_msvc: clangCl,
  }
}

const installedRustTargets = () => {
  const result = spawnSync('rustup', ['target', 'list', '--installed'], { encoding: 'utf8' })
  if (result.status !== 0) return null
  return new Set(
    result.stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean),
  )
}

const cliArgs = process.argv.slice(2)
const noBuild = cliArgs.includes('--no-build')

const requestedArchitectures = () => {
  const args = cliArgs.filter((arg) => arg !== '--no-build')
  const archs = args.length > 0 ? args : ['x64', 'arm64']
  for (const arch of archs) {
    if (!targets.has(arch)) {
      fail(`Unknown architecture "${arch}". Use x64 or arm64.`)
    }
  }
  return archs
}

const indexResources = (makepri, staging) => {
  const priConfig = path.join(path.dirname(staging), `priconfig-${path.basename(staging)}.xml`)
  console.log(`Indexing resources for ${path.basename(staging)}`)
  run(makepri, ['createconfig', '/cf', priConfig, '/dq', 'lang-en-US', '/o'])
  run(makepri, [
    'new',
    '/pr',
    staging,
    '/cf',
    priConfig,
    '/mn',
    path.join(staging, 'AppxManifest.xml'),
    '/of',
    path.join(staging, 'resources.pri'),
    '/o',
  ])
  if (!fs.existsSync(path.join(staging, 'resources.pri'))) {
    fail('makepri did not write resources.pri')
  }
}

const signPackage = (signtool, certificate, password, msixPath) => {
  const base = ['sign', '/fd', 'SHA256', '/f', certificate, '/p', password]
  const stamped = spawnSync(
    signtool,
    [...base, '/tr', 'http://timestamp.digicert.com', '/td', 'SHA256', msixPath],
    { cwd: root, encoding: 'utf8' },
  )
  if (stamped.status === 0) return
  const output = `${stamped.stdout ?? ''}\n${stamped.stderr ?? ''}`
  if (!/timestamp/i.test(output)) {
    if (stamped.stdout) process.stdout.write(stamped.stdout)
    if (stamped.stderr) process.stderr.write(stamped.stderr)
    process.exit(stamped.status ?? 1)
  }
  console.log('Timestamp server unavailable; signing without a timestamp.')
  run(signtool, [...base, msixPath])
}

if (process.platform !== 'win32') {
  if (noBuild) {
    console.log('Skipping MSIX packaging on this platform.')
    process.exit(0)
  }
  fail('MSIX packages can only be built on Windows.')
}

const archs = requestedArchitectures()
const { certificate, password } = loadCertificate()
const subject = certificateSubject(certificate, password)
if (!subject.split(',').map((part) => part.trim()).includes(storePublisher)) {
  fail(`Certificate subject must be ${storePublisher}, got "${subject}"`)
}
console.log(`Using MSIX certificate: ${certificate}`)

const makeappx = findSdkTool('makeappx.exe')
const signtool = findSdkTool('signtool.exe')
const makepri = findSdkTool('makepri.exe')
if (!makeappx || !signtool || !makepri) {
  fail(
    'Windows SDK tools were not found.\n' +
      'Install the Windows 10/11 SDK so makeappx.exe, makepri.exe, and signtool.exe are available.',
  )
}

const installed = installedRustTargets()
if (installed) {
  for (const arch of archs) {
    const triple = targets.get(arch)
    if (!installed.has(triple)) {
      fail(`Rust target ${triple} is not installed. Run: rustup target add ${triple}`)
    }
  }
}

run(process.execPath, [path.join(root, 'scripts/sync-version.mjs')])
const config = JSON.parse(fs.readFileSync(path.join(root, 'tauri.conf.json'), 'utf8'))
const version = storeVersion(config.version)
const fileVersion = config.version
const tauriCli = path.join(root, 'node_modules', '@tauri-apps', 'cli', 'tauri.js')
const manifestTemplate = fs.readFileSync(path.join(root, 'msix', 'AppxManifest.xml'), 'utf8')
const outputDir = path.join(root, 'target', 'release', 'bundle')
fs.mkdirSync(outputDir, { recursive: true })

for (const arch of archs) {
  const triple = targets.get(arch)
  if (!noBuild) {
    console.log(`Building ${arch} (${triple})`)
    run(
      process.execPath,
      [tauriCli, 'build', '--config', 'tauri.microsoftstore.conf.json', '--target', triple],
      arch === 'arm64' ? arm64BuildEnv() : process.env,
    )
  }

  const releaseDir = path.join(root, 'target', triple, 'release')
  const executable = path.join(releaseDir, 'keepcape.exe')
  if (!fs.existsSync(executable)) {
    fail(`Built executable not found: ${executable}`)
  }

  const staging = path.join(root, 'target', 'msix-staging', arch)
  fs.rmSync(staging, { recursive: true, force: true })
  fs.mkdirSync(staging, { recursive: true })
  fs.copyFileSync(executable, path.join(staging, 'keepcape.exe'))
  for (const name of fs.readdirSync(releaseDir)) {
    if (name.toLowerCase().endsWith('.dll')) {
      fs.copyFileSync(path.join(releaseDir, name), path.join(staging, name))
    }
  }
  const imageDir = path.join(root, 'msix', 'images')
  fs.cpSync(imageDir, path.join(staging, 'images'), { recursive: true })
  for (const name of requiredImages) {
    if (!fs.existsSync(path.join(staging, 'images', name))) {
      fail(`Store image not found: ${path.join(imageDir, name)}`)
    }
  }
  const manifest = manifestTemplate
    .replaceAll('{{VERSION}}', version)
    .replaceAll('{{ARCHITECTURE}}', arch)
  if (manifest.includes('{{')) {
    fail('AppxManifest.xml still contains unreplaced placeholders')
  }
  fs.writeFileSync(path.join(staging, 'AppxManifest.xml'), manifest, 'utf8')
  indexResources(makepri, staging)

  const msixPath = path.join(outputDir, `Keepcape-${fileVersion}-${arch}.msix`)
  console.log(`Packing ${msixPath}`)
  run(makeappx, ['pack', '/o', '/d', staging, '/p', msixPath])
  signPackage(signtool, certificate, password, msixPath)
  console.log(`Signed ${msixPath}`)
  recordBundleBuilt([path.basename(msixPath)])
}

const stagingRoot = path.join(root, 'target', 'msix-staging')
fs.rmSync(stagingRoot, { recursive: true, force: true })
fs.rmSync(path.join(outputDir, 'msix'), { recursive: true, force: true })
console.log('Removed MSIX staging files')
