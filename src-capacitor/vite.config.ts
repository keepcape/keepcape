import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import replace from '@rollup/plugin-replace'
import tailwindcss from '@tailwindcss/vite'
import vue from '@vitejs/plugin-vue'
import { defineConfig, type Plugin, type PluginOption } from 'vite'
import pkg from '../package.json' with { type: 'json' }
import { copyPdfjsAssetsPlugin } from '../scripts/copyPdfjsAssets.ts'
import { createKeepcapeCoreAliases, resolveKeepcapeCore } from '../scripts/resolveKeepcapeCore.ts'

const capacitorDir = fileURLToPath(new URL('.', import.meta.url))
const packageDir = resolve(capacitorDir, '..')
const { root: coreRoot, pdfjsDir: corePdfjsDir } = resolveKeepcapeCore(packageDir)
const capacitorPkg = JSON.parse(readFileSync(resolve(capacitorDir, 'package.json'), 'utf8')) as {
  version?: string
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

const copyPlatformConfigPlugin = (mode: string, outDir: string): Plugin => ({
  name: 'copy-capacitor-platform-config',
  writeBundle: () => {
    const from = resolve(capacitorDir, 'custom-config', mode)
    const to = resolve(capacitorDir, outDir, 'config')
    if (!existsSync(from)) {
      return
    }
    const { cpSync, mkdirSync } = require('node:fs') as typeof import('node:fs')
    mkdirSync(to, { recursive: true })
    cpSync(from, to, { recursive: true })
  },
})

const updateChannelPlugin = (): Plugin => ({
  name: 'update-channel',
  closeBundle: () => {
    const channel = process.env.VITE_Channel?.trim()
    if (!channel) {
      return
    }
    const filePath = resolve(capacitorDir, 'dist/config/appconfig.production.json')
    if (!existsSync(filePath)) {
      return
    }
    const appConfig = JSON.parse(readFileSync(filePath, 'utf8')) as Record<string, unknown>
    const apiSettings = (appConfig.apiSettings as Record<string, unknown> | undefined) ?? {}
    const payment = (appConfig.payment as Record<string, unknown> | undefined) ?? {}
    if (channel === 'google_play') {
      payment.platforms = ['googlepay']
      apiSettings.appId = 15
      appConfig.store = {
        reviewUrl: 'https://play.google.com/store/apps/details?id=com.keepcape.reader',
      }
    } else if (channel === 'ios_store') {
      payment.platforms = ['applepay']
    } else if (channel === 'general') {
      payment.platforms = ['alipay', 'wechatpay','paypal']
      appConfig.store = { reviewKind: 'cn-oem' }
      // payment.platforms = ['alipay','paypal']
    }
    appConfig.apiSettings = apiSettings
    appConfig.payment = payment
    console.log('payment updated', payment)
    writeFileSync(filePath, JSON.stringify(appConfig, null, 2))
  },
})

export default defineConfig(({ mode }) => {
  const platformMode = mode === 'ios' ? 'ios' : 'android'
  const outDir = 'dist'

  return {
    root: capacitorDir,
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
      copyPlatformConfigPlugin(platformMode, outDir),
      replace({
        preventAssignment: true,
        values: {
          __LHX_READER_VERSION__: pkg.version,
          __LHX_PREVENT_CACHE_HASH__: Date.now().toString(),
          __LHX_READER_BUNDLE_ID__: capacitorPkg.packageName ?? 'com.keepcape.reader',
          __LHX_READER_ANDROID_BUNDLE_ID__: capacitorPkg.packageName ?? 'com.keepcape.reader',
        },
      }),
      updateChannelPlugin(),
    ],
    resolve: {
      alias: [
        ...createKeepcapeCoreAliases(packageDir),
        { find: /^@\//, replacement: `${resolve(packageDir, 'src').replace(/\\/g, '/')}/` },
        {
          find: /^keepcape-plugin$/,
          replacement: resolve(capacitorDir, 'src/keepcape-plugin/src/index.ts').replace(/\\/g, '/'),
        },
        {
          find: /^keepcape-plugin\/(.*)/,
          replacement: `${resolve(capacitorDir, 'src/keepcape-plugin').replace(/\\/g, '/')}/$1`,
        },
      ],
    },
    optimizeDeps: {
      exclude: ['pdfjs'],
    },
    server: {
      host: true,
      port: 5184,
      fs: {
        allow: [packageDir, coreRoot, capacitorDir],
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
      emptyOutDir: true,
      outDir: resolve(capacitorDir, outDir),
      sourcemap: false,
      minify: true,
    },
  }
})
