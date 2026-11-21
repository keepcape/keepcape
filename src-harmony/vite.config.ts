import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import replace from '@rollup/plugin-replace'
import tailwindcss from '@tailwindcss/vite'
import vue from '@vitejs/plugin-vue'
import { defineConfig, type Plugin, type PluginOption } from 'vite'
import pkg from '../package.json' with { type: 'json' }
import { copyPdfjsAssetsPlugin } from '../scripts/copyPdfjsAssets.ts'
import { createKeepcapeCoreAliases, resolveKeepcapeCore } from '../scripts/resolveKeepcapeCore.ts'

const harmonyDir = fileURLToPath(new URL('.', import.meta.url))
const packageDir = resolve(harmonyDir, '..')
const { root: coreRoot, pdfjsDir: corePdfjsDir } = resolveKeepcapeCore(packageDir)
const harmonyPkg = JSON.parse(readFileSync(resolve(harmonyDir, 'package.json'), 'utf8')) as {
  packageName?: string
}

const stubPdfjsNodeDepsPlugin = (): PluginOption => ({
  name: 'stub-pdfjs-node-deps',
  resolveId(id) {
    if (id === 'path2d' || id === 'canvas') {
      return `\0stub-pdfjs-node-dep:${id}`
    }
    return null
  },
  load(id) {
    if (id.startsWith('\0stub-pdfjs-node-dep:')) {
      return 'export default {}'
    }
    return null
  },
})

const copyPlatformConfigPlugin = (outDir: string): Plugin => ({
  name: 'copy-harmony-platform-config',
  writeBundle: () => {
    const from = resolve(harmonyDir, 'custom-config', 'harmony')
    const to = resolve(harmonyDir, outDir, 'config')
    if (!existsSync(from)) {
      return
    }
    const { cpSync, mkdirSync } = require('node:fs') as typeof import('node:fs')
    mkdirSync(to, { recursive: true })
    cpSync(from, to, { recursive: true })
  },
})

export default defineConfig(() => {
  const outDir = 'dist'
  return {
    root: harmonyDir,
    base: './',
    publicDir: resolve(packageDir, 'public'),
    envDir: packageDir,
    plugins: [
      stubPdfjsNodeDepsPlugin(),
      vue(),
      tailwindcss(),
      copyPdfjsAssetsPlugin({
        corePdfjsDir,
      }),
      copyPlatformConfigPlugin(outDir),
      replace({
        preventAssignment: true,
        values: {
          __LHX_READER_VERSION__: pkg.version,
          __LHX_PREVENT_CACHE_HASH__: Date.now().toString(),
          __LHX_READER_BUNDLE_ID__: harmonyPkg.packageName ?? 'com.keepcape.reader',
          __LHX_READER_ANDROID_BUNDLE_ID__: harmonyPkg.packageName ?? 'com.keepcape.reader',
        },
      }),
    ],
    resolve: {
      alias: [
        ...createKeepcapeCoreAliases(packageDir),
        { find: /^@\//, replacement: `${resolve(packageDir, 'src').replace(/\\/g, '/')}/` },
      ],
    },
    optimizeDeps: {
      exclude: ['pdfjs'],
    },
    server: {
      host: true,
      port: 5185,
      fs: {
        allow: [packageDir, coreRoot, harmonyDir],
      },
    },
    worker: {
      format: 'iife',
    },
    assetsInclude: ['**/*.wasm'],
    build: {
      target: 'es2020',
      cssTarget: ['chrome87', 'edge87', 'firefox78', 'safari15'],
      emptyOutDir: true,
      outDir: resolve(harmonyDir, outDir),
      sourcemap: false,
      minify: true,
    },
  }
})
