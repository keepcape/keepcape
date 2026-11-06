import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mergeConfig } from 'vite'
import { defineConfig } from 'vitest/config'
import viteConfig from './vite.config.ts'

const packageDir = fileURLToPath(new URL('.', import.meta.url))

const resolvedViteConfig = await viteConfig({
  command: 'serve',
  mode: 'test',
  isSsrBuild: false,
  isPreview: false,
})

export default mergeConfig(
  resolvedViteConfig,
  defineConfig({
    resolve: {
      alias: {
        'keepcape-plugin': resolve(
          packageDir,
          'src-capacitor/src/keepcape-plugin/src/index.ts',
        ),
        '@capacitor/app': resolve(packageDir, 'src-capacitor/node_modules/@capacitor/app'),
        '@capacitor/inappbrowser': resolve(
          packageDir,
          'src-capacitor/node_modules/@capacitor/inappbrowser',
        ),
      },
    },
    test: {
      environment: 'jsdom',
      include: ['tests/**/*.{test,spec}.ts'],
      exclude: ['tests/e2e/**'],
      setupFiles: ['./tests/setup.ts'],
    },
  }),
)
