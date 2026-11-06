import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import CopyPlugin from 'copy-webpack-plugin'
import webpack from 'webpack'
import { parse } from 'yaml'
import { compile, logCompileOutput } from '@webextension-toolbox/webextension-toolbox/dist/common/index.js'
import { applyManifestVersion, readExtensionVersion } from './extension-version.mjs'

const extensionDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const rc = parse(readFileSync(resolve(extensionDir, '.webextensiontoolboxrc'), 'utf8'))
const uiDir = resolve(extensionDir, 'dist/ui')
const appDir = resolve(extensionDir, 'app')

const skipPluginNames = new Set(['WebpackBar', 'Webpackbar', 'CopyPlugin'])

const injectManifestVersionPlugin = {
  apply: (compiler) => {
    compiler.hooks.thisCompilation.tap('inject-manifest-version', (compilation) => {
      compilation.hooks.processAssets.tap(
        {
          name: 'inject-manifest-version',
          stage: webpack.Compilation.PROCESS_ASSETS_STAGE_SUMMARIZE,
        },
        () => {
          const asset = compilation.getAsset('manifest.json')
          if (!asset) {
            return
          }
          const manifest = applyManifestVersion(JSON.parse(asset.source.source().toString()))
          compilation.updateAsset(
            'manifest.json',
            new compiler.webpack.sources.RawSource(`${JSON.stringify(manifest, null, 2)}\n`),
          )
        },
      )
    })
  },
}

const patchWebpack = (config, vendor) => {
  config.plugins = (config.plugins ?? []).filter((plugin) => !skipPluginNames.has(plugin?.constructor?.name))
  config.entry = {
    background: resolve(appDir, 'background.js'),
  }
  config.plugins.push(injectManifestVersionPlugin)
  config.plugins.push(
    new CopyPlugin({
      patterns: [
        {
          from: uiDir,
          to: config.output.path,
        },
        {
          from: resolve(appDir, 'config', vendor),
          to: resolve(config.output.path, 'config'),
        },
        {
          from: resolve(appDir, '_locales'),
          to: resolve(config.output.path, '_locales'),
        },
        {
          from: resolve(appDir, 'images'),
          to: resolve(config.output.path, 'images'),
        },
        {
          from: resolve(appDir, 'rules'),
          to: resolve(config.output.path, 'rules'),
        },
      ],
    }),
  )
  return config
}

const [mode, vendor = 'chrome'] = process.argv.slice(2)
if (mode !== 'build' && mode !== 'dev') {
  console.error('Usage: node scripts/webext.mjs <build|dev> [chrome|edge]')
  process.exit(1)
}

const version = readExtensionVersion()
const options = {
  vendor,
  src: rc.src ?? 'app',
  target: rc.target ?? 'dist/[vendor]',
  devtool: rc.devtool === 'false' ? false : (rc.devtool ?? false),
  compileIgnore: rc.compileIgnore ?? [],
  copyIgnore: rc.copyIgnore ?? [],
  minimize: false,
  autoReload: mode === 'dev',
  manifestValidation: rc.manifestValidation !== false,
  outputFilename: `reader-browser-extension.v${version}.${vendor}`,
  webpack: (config) => patchWebpack(config, vendor),
}

const compiler = await compile(options)
if (mode === 'dev') {
  compiler.watch({}, logCompileOutput.bind(null, options))
} else {
  compiler.run((error, stats) => {
    logCompileOutput(options, error, stats)
    if (error || stats?.hasErrors()) {
      process.exitCode = 1
    }
    compiler.close((closeError) => {
      if (closeError) {
        console.error(closeError)
        process.exitCode = 1
      }
    })
  })
}
