const fs = require('fs')
const path = require('path')
const { spawnSync } = require('child_process')

const root = path.join(__dirname, '..')

const parseEnv = (filePath) => {
  const props = {}
  for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const idx = trimmed.indexOf('=')
    if (idx === -1) continue
    const key = trimmed.slice(0, idx).trim()
    let value = trimmed.slice(idx + 1).trim()
    if (
      (value.startsWith("'") && value.endsWith("'")) ||
      (value.startsWith('"') && value.endsWith('"'))
    ) {
      value = value.slice(1, -1)
    }
    props[key] = value
  }
  return props
}

const resolveSigningEnvPath = () => {
  if (process.env.ELECTRON_SIGNING_ENV) {
    return path.resolve(process.env.ELECTRON_SIGNING_ENV)
  }
  const localPath = path.join(root, '.env')
  if (!fs.existsSync(localPath)) return null
  const local = parseEnv(localPath)
  return local.ELECTRON_SIGNING_ENV ? path.resolve(local.ELECTRON_SIGNING_ENV) : null
}

const signingPath = resolveSigningEnvPath()
const env = { ...process.env }
const args = process.argv.slice(2)
const isWinBuild = args.includes('--win')

if (signingPath) {
  if (!fs.existsSync(signingPath)) {
    console.error(`Signing env file not found: ${signingPath}`)
    process.exit(1)
  }
  const secrets = parseEnv(signingPath)
  const signingDir = path.dirname(signingPath)
  for (const [key, raw] of Object.entries(secrets)) {
    if (key === 'ELECTRON_SIGNING_ENV') continue
    // Windows AppX 不走本地 pfx；避免误注入 CSC_* 导致 signtool 失败
    if (isWinBuild && (key === 'CSC_LINK' || key === 'WIN_CSC_LINK' || key === 'CSC_KEY_PASSWORD')) {
      continue
    }
    let value = raw
    if ((key === 'CSC_LINK' || key === 'WIN_CSC_LINK') && value && !path.isAbsolute(value)) {
      value = path.resolve(signingDir, value)
    }
    env[key] = value
  }
} else {
  console.warn(
    'No ELECTRON_SIGNING_ENV pointer found in .env.\n' +
      'Code signing secrets will not be loaded from an external file.'
  )
}

if (isWinBuild) {
  delete env.CSC_LINK
  delete env.WIN_CSC_LINK
  delete env.CSC_KEY_PASSWORD
}

if (!args.length) {
  console.error('Usage: node scripts/macos-signing-env.js <command> [args...]')
  process.exit(1)
}

const result = spawnSync(args[0], args.slice(1), {
  stdio: 'inherit',
  cwd: root,
  shell: true,
  env,
})
process.exit(result.status ?? 1)
