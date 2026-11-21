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

if (!existsSync(propertiesPath)) {
  fail('Missing harmony/local.properties')
}

const properties = readProperties(propertiesPath)
const nodeDir = properties.get('nodejs.dir')
if (!nodeDir) {
  fail('nodejs.dir is missing from harmony/local.properties')
}

const toolsDir = dirname(nodeDir)
const node = resolve(nodeDir, 'node.exe')
const ohpm = resolve(toolsDir, 'ohpm/bin/pm-cli.js')
const hvigor = resolve(toolsDir, 'hvigor/bin/hvigorw.js')
if (!existsSync(node) || !existsSync(ohpm) || !existsSync(hvigor)) {
  fail(`DevEco tools not found next to ${nodeDir}`)
}

const env = {
  ...process.env,
  NODE_HOME: nodeDir,
  PATH: `${nodeDir};${process.env.PATH ?? ''}`,
}
const sdkDir = properties.get('sdk.dir')
if (sdkDir) {
  env.DEVECO_SDK_HOME = sdkDir
}

const run = (script, args) => {
  const result = spawnSync(node, [script, ...args], {
    cwd: projectDir,
    env,
    stdio: 'inherit',
  })
  if (result.status !== 0) {
    process.exit(result.status ?? 1)
  }
}

run(ohpm, ['install'])
run(hvigor, ['assembleHap', '-p', 'product=default', '-p', 'buildMode=debug', '--no-daemon'])

const outputDir = resolve(projectDir, 'entry/build/default/outputs/default')
const signed = resolve(outputDir, 'entry-default-signed.hap')
const unsigned = resolve(outputDir, 'entry-default-unsigned.hap')
const source = existsSync(signed) ? signed : unsigned
if (!existsSync(source)) {
  fail(`HAP not found in ${outputDir}`)
}

const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
const version = typeof pkg.version === 'string' ? pkg.version.trim() : ''
if (!version) {
  fail('package.json version is missing')
}

const outDir = resolve(root, 'out')
mkdirSync(outDir, { recursive: true })
const target = resolve(outDir, `Keepcape-${version}.hap`)
copyFileSync(source, target)
console.log(`Wrote ${target}`)
