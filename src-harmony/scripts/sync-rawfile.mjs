import { cpSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const harmonyDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const from = resolve(harmonyDir, 'dist')
const to = resolve(harmonyDir, 'harmony/entry/src/main/resources/rawfile/www')

rmSync(to, { recursive: true, force: true })
mkdirSync(to, { recursive: true })
cpSync(from, to, { recursive: true })
console.log(`Copied ${from} to ${to}`)
