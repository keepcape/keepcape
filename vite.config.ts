import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import replace from '@rollup/plugin-replace'
import tailwindcss from '@tailwindcss/vite'
import vue from '@vitejs/plugin-vue'
import { visualizer } from 'rollup-plugin-visualizer'
import { defineConfig, type PluginOption } from 'vite'
import pkg from './package.json' with { type: 'json' }
import { copyPdfjsAssetsPlugin } from './scripts/copyPdfjsAssets.ts'
import { createKeepcapeCoreAliases, resolveKeepcapeCore } from './scripts/resolveKeepcapeCore.ts'

const packageDir = fileURLToPath(new URL('.', import.meta.url))
const { root: coreRoot, pdfjsDir: corePdfjsDir } = resolveKeepcapeCore(packageDir)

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

const SOURCEMAP_COMMENT = /(?:\/\/[#@]\s*sourceMappingURL=\S+|\/\*[#@]\s*sourceMappingURL=[\s\S]*?\*\/)/g

const stripSourcemapComments = (code: string) => code.replace(SOURCEMAP_COMMENT, '')

const shouldStripSourcemap = (url = '', contentType = '') =>
  url.includes('/node_modules/')
  // /javascript|ecmascript|css/.test(contentType) ||
  // /\.(?:[cm]?[jt]sx?|mjs|css|vue)(?:$|\?)/.test(url)

const stripDevSourcemapPlugin = (): PluginOption => ({
  name: 'strip-dev-sourcemap',
  apply: 'serve',
  enforce: 'post',
  configureServer: (server) => {
    server.middlewares.use((req, res, next) => {
      const write = res.write.bind(res)
      const end = res.end.bind(res)
      const chunks: Buffer[] = []

      res.write = ((chunk: unknown, encoding?: BufferEncoding, callback?: () => void) => {
        if (chunk != null) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string))
        }
        if (typeof encoding === 'function') {
          ;(encoding as () => void)()
        } else {
          callback?.()
        }
        return true
      }) as typeof res.write

      res.end = ((chunk?: unknown) => {
        if (chunk != null) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string))
        }
        let body = Buffer.concat(chunks)
        const type = String(res.getHeader('content-type') ?? '')
        if (shouldStripSourcemap(req.url ?? '', type) && body.includes('sourceMappingURL')) {
          console.log('stripping sourcemap', req.url)
          body = Buffer.from(stripSourcemapComments(body.toString('utf8')))
          res.setHeader('content-length', body.length)
        }
        res.write = write
        res.end = end
        return end(body)
      }) as typeof res.end

      next()
    })
  },
})

export default defineConfig(({ mode }) => {
  const isAnalyze = mode === 'analyze'

  return {
    base: mode === 'development' || mode === 'test'
      ? '/'
      : 'https://cdn.tiefeiying.com/keepcape/reader/',
    plugins: [
      stubPdfjsNodeDepsPlugin(),
      stripDevSourcemapPlugin(),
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
      isAnalyze &&
        (visualizer({
          filename: resolve(packageDir, 'dist/stats.html'),
          title: '@keepcape/reader bundle',
          template: 'treemap',
          gzipSize: true,
          brotliSize: true,
          sourcemap: true,
          open: true,
        }) as PluginOption),
    ],
    resolve: {
      alias: [
        ...createKeepcapeCoreAliases(packageDir),
        { find: /^@\//, replacement: `${resolve(packageDir, 'src').replace(/\\/g, '/')}/` },
      ],
    },
    css: {
      devSourcemap: false,
    },
    server: {
      host: '127.0.0.1',
      port: 5151,
      fs: {
        allow: [packageDir, coreRoot],
      },
      watch: {
        ignored: [
          '**/src-electron/**',
          '**/src-capacitor/**',
          '**/src-browser-extensions/**',
          '**/src-tauri/**',
          '**/src-harmony/**',
          '**/dist/**',
          '**/core/pdfjs/**',
        ],
      },
    },
    worker: {
      format: 'iife',
    },
    assetsInclude: ['**/*.wasm'],
    build: {
      target: 'es2020',
      // Keep inset-inline-* so start/end follow `dir`, not :lang(). es2020 minify
      // rewrites them to physical left/right and breaks RTL sidebars.
      cssTarget: ['chrome87', 'edge87', 'firefox78', 'safari15'],
      sourcemap: isAnalyze,
      rollupOptions: {
        output: {
          manualChunks(id) {
            const normalized = id.replace(/\\/g, '/')
            if (!normalized.includes('/node_modules/')) {
              return
            }
            if (
              normalized.includes('/vue/') ||
              normalized.includes('/@vue/') ||
              normalized.includes('/vue-router/') ||
              normalized.includes('/pinia/')
            ) {
              return 'vue-vendor'
            }
            if (normalized.includes('/@lucide/')) {
              return 'lucide'
            }
          },
        },
      },
    },
  }
})
