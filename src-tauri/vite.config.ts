import { copyFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import replace from '@rollup/plugin-replace'
import tailwindcss from '@tailwindcss/vite'
import vue from '@vitejs/plugin-vue'
import { defineConfig, type Plugin } from 'vite'
import { copyPdfjsAssetsPlugin } from '../scripts/copyPdfjsAssets'
import { createKeepcapeCoreAliases, resolveKeepcapeCore } from '../scripts/resolveKeepcapeCore'
import readerPkg from '../package.json' with { type: 'json' }

const tauriDir = fileURLToPath(new URL('.', import.meta.url))
const readerDir = fileURLToPath(new URL('..', import.meta.url))
const { root: coreRoot, pdfjsDir: corePdfjsDir } = resolveKeepcapeCore(readerDir)

const stubPdfjsNodeDepsPlugin = (): Plugin => ({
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

const configFolder = (platform: string | undefined) => {
  if (platform === 'windows') {
    return 'windows'
  }
  if (platform === 'darwin') {
    return 'macos'
  }
  if (platform === 'linux') {
    return 'linux'
  }
  return undefined
}

const copyDesktopConfigPlugin = (): Plugin => ({
  name: 'copy-tauri-desktop-config',
  apply: 'build',
  writeBundle() {
    const folder = configFolder(process.env.TAURI_ENV_PLATFORM)
    if (!folder) {
      return
    }
    const src = resolve(readerDir, `src-electron/custom-config/${folder}/appconfig.production.json`)
    const destDir = resolve(tauriDir, 'dist/config')
    mkdirSync(destDir, { recursive: true })
    copyFileSync(src, resolve(destDir, 'appconfig.production.json'))
  },
})

export default defineConfig({
  root: tauriDir,
  base: '/',
  publicDir: resolve(readerDir, 'public'),
  clearScreen: false,
  envPrefix: ['VITE_', 'TAURI_ENV_'],
  optimizeDeps: {
    exclude: ['pdfjs'],
  },
  worker: {
    format: 'es',
  },
  assetsInclude: ['**/*.wasm'],
  plugins: [
    stubPdfjsNodeDepsPlugin(),
    vue(),
    tailwindcss(),
    copyPdfjsAssetsPlugin({
      corePdfjsDir,
    }),
    copyDesktopConfigPlugin(),
    replace({
      preventAssignment: true,
      values: {
        __LHX_READER_VERSION__: readerPkg.version,
        __LHX_PREVENT_CACHE_HASH__: Date.now().toString(),
      },
    }),
  ],
  server: {
    host: '127.0.0.1',
    port: 5210,
    strictPort: true,
    fs: {
      allow: [tauriDir, readerDir, coreRoot],
    },
    watch: {
      ignored: ['**/target/**'],
    },
  },
  resolve: {
    preserveSymlinks: true,
    alias: [
      ...createKeepcapeCoreAliases(readerDir),
      { find: /^@\//, replacement: `${resolve(readerDir, 'src').replace(/\\/g, '/')}/` },
    ],
  },
  build: {
    target: 'es2020',
    cssTarget: ['chrome87', 'edge87', 'firefox78', 'safari15'],
    outDir: resolve(tauriDir, 'dist'),
    emptyOutDir: true,
  },
})
