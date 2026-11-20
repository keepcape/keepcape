import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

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

for (const [index, triple] of targets.entries()) {
  const args = ['build']
  if (triple) args.push('--target', triple)
  if (index > 0 || requested.length > 0) args.push('--config', skipFrontendPath)
  const env = triple === 'aarch64-pc-windows-msvc' ? arm64BuildEnv() : process.env
  const tauriCli = path.join(root, 'node_modules', '@tauri-apps', 'cli', 'tauri.js')
  console.log(triple ? `tauri build --target ${triple}` : 'tauri build')
  const result = spawnSync(process.execPath, [tauriCli, ...args], {
    cwd: root,
    stdio: 'inherit',
    env,
  })
  if ((result.status ?? 1) !== 0) {
    fail(`tauri build failed${triple ? ` for ${triple}` : ''}`)
  }
}
