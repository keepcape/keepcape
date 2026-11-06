import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import replace from '@rollup/plugin-replace'
import tailwindcss from '@tailwindcss/vite'
import vue from '@vitejs/plugin-vue'
import { defineConfig, type Plugin, type PluginOption } from 'vite'
import pkg from '../package.json' with { type: 'json' }
import { copyPdfjsAssetsPlugin } from '../scripts/copyPdfjsAssets.ts'
import { createKeepcapeCoreAliases, resolveKeepcapeCore } from '../scripts/resolveKeepcapeCore.ts'

const extensionDir = fileURLToPath(new URL('.', import.meta.url))
const packageDir = resolve(extensionDir, '..')
const { root: coreRoot, pdfjsDir: corePdfjsDir } = resolveKeepcapeCore(packageDir)
const isWatch = process.argv.includes('--watch')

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

const stripExtensionUnsafeHtmlPlugin = (): Plugin => ({
  name: 'extension-html-csp-safe',
  generateBundle: (_options, bundle) => {
    for (const item of Object.values(bundle)) {
      if (item.type !== 'chunk') {
        continue
      }
      item.code = item.code.replace(/s\.crossOrigin=`*`,/g, '')
    }
  },
  transformIndexHtml: (html) =>
    html
      .replace(/ crossorigin(?:="anonymous")?/g, '')
      .replace(/<link rel="modulepreload"[^>]*>\s*/g, ''),
})

export default defineConfig({
  root: extensionDir,
  // Same as the original extension: root-absolute URLs resolve to
  // chrome-extension://<id>/... and are not affected by <base target="_blank">.
  base: '/',
  publicDir: resolve(packageDir, 'public'),
  envDir: packageDir,
  plugins: [
    stubPdfjsNodeDepsPlugin(),
    vue(),
    tailwindcss(),
    copyPdfjsAssetsPlugin({
      corePdfjsDir,
    }),
    replace({
      preventAssignment: true,
      values: {
        __LHX_READER_VERSION__: pkg.version,
        __LHX_PREVENT_CACHE_HASH__: Date.now().toString(),
      },
    }),
    stripExtensionUnsafeHtmlPlugin(),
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
    host: '127.0.0.1',
    port: 5152,
    fs: {
      allow: [packageDir, coreRoot],
    },
  },
  worker: {
    format: 'iife',
  },
  assetsInclude: ['**/*.wasm'],
  build: {
    target: 'es2020',
    // Keep inset-inline-* so start/end follow `dir`, not :lang().
    cssTarget: ['chrome87', 'edge87', 'firefox78', 'safari15'],
    emptyOutDir: !isWatch,
    outDir: resolve(extensionDir, 'dist/ui'),
    sourcemap: false,
    cssCodeSplit: false,
    modulePreload: false,
  },
})
