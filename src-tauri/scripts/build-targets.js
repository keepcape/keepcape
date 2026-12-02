import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { resetBundleBuilt } from './bundle-built.js'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

const matrix = {
  win32: ['x86_64-pc-windows-msvc', 'aarch64-pc-windows-msvc'],
  linux: ['x86_64-unknown-linux-gnu', 'aarch64-unknown-linux-gnu'],
  darwin: ['aarch64-apple-darwin', 'x86_64-apple-darwin'],
}

const fail = (message) => {
  console.error(message)
  process.exit(1)
}

const commandOutput = (command, args) => {
  const result = spawnSync(command, args, { cwd: root, encoding: 'utf8' })
  if (result.status !== 0) return ''
  return result.stdout ?? ''
}

const installedTargets = () =>
  new Set(
    commandOutput('rustup', ['target', 'list', '--installed'])
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean),
  )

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

const linuxArm64BuildEnv = () => {
  const linker = 'aarch64-linux-gnu-gcc'
  const webkitPc = '/usr/lib/aarch64-linux-gnu/pkgconfig/webkit2gtk-4.1.pc'
  const linkerFound = commandOutput('sh', ['-c', 'command -v aarch64-linux-gnu-gcc']).trim()
  if (!linkerFound || !fs.existsSync(webkitPc)) {
    fail(
      'Linux ARM64 builds need the aarch64 cross toolchain and WebKitGTK.\n' +
        'Run: bash scripts/setup-linux.sh',
    )
  }
  console.log(`Using ${linker} for Linux ARM64`)
  const pkgConfigLibdir = ['/usr/lib/aarch64-linux-gnu/pkgconfig', '/usr/share/pkgconfig'].join(':')
  return {
    ...process.env,
    CARGO_TARGET_AARCH64_UNKNOWN_LINUX_GNU_LINKER: linker,
    CC_aarch64_unknown_linux_gnu: linker,
    'CC_aarch64-unknown-linux-gnu': linker,
    CXX_aarch64_unknown_linux_gnu: 'aarch64-linux-gnu-g++',
    'CXX_aarch64-unknown-linux-gnu': 'aarch64-linux-gnu-g++',
    PKG_CONFIG_ALLOW_CROSS: '1',
    PKG_CONFIG_LIBDIR: pkgConfigLibdir,
  }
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

const selectTargets = () => {
  const available = installedTargets()
  let selected = (matrix[process.platform] ?? []).filter((triple) => available.has(triple))
  if (
    process.platform === 'darwin'
    && selected.includes('aarch64-apple-darwin')
    && selected.includes('x86_64-apple-darwin')
  ) {
    selected = ['universal-apple-darwin']
  }
  if (selected.length === 0) return [null]
  const missing = (matrix[process.platform] ?? []).filter((triple) => !available.has(triple))
  for (const triple of missing) {
    console.log(`skip ${triple}: rust target is not installed`)
  }
  return selected
}

const requested = process.argv.slice(2)
const targets = requested.length > 0 ? requested : selectTargets()
const skipFrontendPath = path.join(root, 'target', 'skip-frontend.json')
fs.mkdirSync(path.dirname(skipFrontendPath), { recursive: true })
fs.writeFileSync(skipFrontendPath, `${JSON.stringify({ build: { beforeBuildCommand: '' } })}\n`)

const devtools = process.env.KEEPAPE_DEVTOOLS === '1'
resetBundleBuilt()

const useMicrosoftStore = (triple) =>
  process.platform === 'win32' && (!triple || triple.endsWith('pc-windows-msvc'))

for (const [index, triple] of targets.entries()) {
  const args = ['build']
  if (triple) args.push('--target', triple)
  if (devtools) args.push('--features', 'devtools')
  if (useMicrosoftStore(triple)) args.push('--config', 'tauri.microsoftstore.conf.json')
  if (index > 0 || requested.length > 0) args.push('--config', skipFrontendPath)
  const env = (() => {
    if (triple === 'aarch64-pc-windows-msvc') return arm64BuildEnv()
    if (triple === 'aarch64-unknown-linux-gnu') return linuxArm64BuildEnv()
    return process.env
  })()
  const tauriCli = path.join(root, 'node_modules', '@tauri-apps', 'cli', 'tauri.js')
  const described = ['tauri build']
  if (triple) described.push(`--target ${triple}`)
  if (devtools) described.push('--features devtools')
  if (useMicrosoftStore(triple)) described.push('--config tauri.microsoftstore.conf.json')
  console.log(described.join(' '))
  const result = spawnSync(process.execPath, [tauriCli, ...args], {
    cwd: root,
    stdio: 'inherit',
    env,
  })
  if ((result.status ?? 1) !== 0) {
    fail(`tauri build failed${triple ? ` for ${triple}` : ''}`)
  }
}
