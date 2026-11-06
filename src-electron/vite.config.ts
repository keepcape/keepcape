import fs from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import replace from '@rollup/plugin-replace'
import tailwindcss from '@tailwindcss/vite'
import vue from '@vitejs/plugin-vue'
import { defineConfig, type Plugin } from 'vite'
import electron from 'vite-plugin-electron/simple'
import { copyPdfjsAssetsPlugin } from '../scripts/copyPdfjsAssets'
import { createKeepcapeCoreAliases, resolveKeepcapeCore } from '../scripts/resolveKeepcapeCore'
import pkg from './package.json'
import readerPkg from '../package.json'

const electronDir = fileURLToPath(new URL('.', import.meta.url))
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

const copyFiles = (pairs: Array<{ src: string; dest: string }>) => {
  for (const { src, dest } of pairs) {
    if (!fs.existsSync(src)) {
      continue
    }
    fs.mkdirSync(dest, { recursive: true })
    const stat = fs.statSync(src)
    if (stat.isDirectory()) {
      fs.cpSync(src, dest, { recursive: true })
      continue
    }
    fs.copyFileSync(src, resolve(dest, src.split(/[/\\]/).pop() ?? src))
  }
}

const copyStaticPlugin = (targets: Array<{ src: string; dest: string }>): Plugin => ({
  name: 'copy-electron-static',
  writeBundle() {
    copyFiles(targets)
  },
})

export default defineConfig((env) => {
  const command = env.command
  const isServe = command === 'serve'
  const isBuild = command === 'build'
  const sourcemap = isServe || !!process.env.VSCODE_DEBUG
  const platform = env.mode

  return {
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
      isBuild
        ? copyStaticPlugin([
            {
              src: resolve(electronDir, `custom-config/${platform}`),
              dest: resolve(electronDir, '.vite/renderer/main_window/config'),
            },
            { src: resolve(electronDir, 'home'), dest: resolve(electronDir, '.vite/build') },
          ])
        : undefined,
      replace({
        preventAssignment: true,
        values: {
          __LHX_READER_VERSION__: readerPkg.version,
          __LHX_PREVENT_CACHE_HASH__: Date.now().toString(),
        },
      }),
      electron({
        main: {
          entry: './src/main.ts',
          onstart({ startup }) {
            if (process.env.VSCODE_DEBUG) {
              console.log('[startup] Electron App')
            } else if (process.env.VITE_Inspect_Port) {
              startup(['.', `--inspect=${process.env.VITE_Inspect_Port}`])
            } else {
              startup()
            }
          },
          vite: {
            plugins: [
              copyStaticPlugin([
                { src: resolve(electronDir, 'icons'), dest: resolve(electronDir, '.vite/build/icons') },
                { src: resolve(electronDir, 'home'), dest: resolve(electronDir, '.vite/build') },
              ]),
            ],
            define: {
              MAIN_WINDOW_VITE_DEV_SERVER_URL: JSON.stringify(
                isServe ? pkg.debug.env.VITE_DEV_SERVER_URL : '',
              ),
              MAIN_WINDOW_VITE_NAME: JSON.stringify('main_window'),
            },
            build: {
              sourcemap,
              minify: isBuild,
              outDir: '.vite/build',
              emptyOutDir: true,
              rollupOptions: {
                external: Object.keys('dependencies' in pkg ? pkg.dependencies : {}),
              },
            },
          },
        },
        preload: {
          input: './src/preload.ts',
          vite: {
            build: {
              sourcemap: sourcemap ? 'inline' : undefined,
              minify: isBuild,
              outDir: '.vite/preload',
              emptyOutDir: true,
              rollupOptions: {
                external: Object.keys('dependencies' in pkg ? pkg.dependencies : {}),
              },
            },
          },
        },
      }),
    ],
    server: (() => {
      const url = new URL(pkg.debug.env.VITE_DEV_SERVER_URL)
      return {
        fs: {
          allow: [electronDir, readerDir, coreRoot],
        },
        host: true,
        port: Number(url.port),
      }
    })(),
    resolve: {
      preserveSymlinks: true,
      alias: [
        ...createKeepcapeCoreAliases(readerDir),
        { find: /^@\//, replacement: `${resolve(readerDir, 'src').replace(/\\/g, '/')}/` },
      ],
    },
    clearScreen: false,
    base: './',
    build: {
      target: 'es2020',
      // Keep inset-inline-* so start/end follow `dir`, not :lang().
      cssTarget: ['chrome87', 'edge87', 'firefox78', 'safari15'],
      outDir: '.vite/renderer/main_window',
      emptyOutDir: true,
    },
    publicDir: resolve(readerDir, 'public'),
  }
})
