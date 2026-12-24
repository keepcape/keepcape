import js from '@eslint/js'
import pluginVue from 'eslint-plugin-vue'
import tseslint from 'typescript-eslint'
import vueParser from 'vue-eslint-parser'

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      '**/dist/**',
      'node_modules/**',
      '**/node_modules/**',
      'vendor/**',
      'coverage/**',
      'public/pdfjs/**',
      'src-browser-extensions/dist/**',
      'src-browser-extensions/packages/**',
      'src-browser-extensions/node_modules/**',
      'src-electron/node_modules/**',
      'src-electron/.vite/**',
      'src-electron/out/**',
      'src-capacitor/node_modules/**',
      'src-capacitor/android/**',
      'src-capacitor/ios/**',
      'src-tauri/node_modules/**',
      'src-tauri/target/**',
      'src-tauri/dist/**',
      'src-harmony/node_modules/**',
      'src-harmony/harmony/**',
      'src-harmony/out/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...pluginVue.configs['flat/recommended'],
  {
    files: ['**/*.vue'],
    languageOptions: {
      parser: vueParser,
      parserOptions: {
        parser: tseslint.parser,
        extraFileExtensions: ['.vue'],
        sourceType: 'module',
      },
    },
  },
  {
    files: ['**/*.{ts,tsx,vue}'],
    rules: {
      'vue/multi-word-component-names': 'off',
      'vue/require-default-prop': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: ['src/**/*.ts'],
    ignores: [
      'src/hostContext.ts',
      'src/AppHost.ts',
      'src/components/bookshelf/shelfPorts.ts',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@/hostContext',
              message: 'Business modules must receive host capabilities as interfaces or ports.',
            },
          ],
          patterns: [
            {
              group: ['**/hostContext', '**/hostContext.ts'],
              message: 'Business modules must receive host capabilities as interfaces or ports.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/storage/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@/hostContext',
              message: 'Business modules must receive host capabilities as interfaces or ports.',
            },
          ],
          patterns: [
            {
              group: ['**/hostContext', '**/hostContext.ts'],
              message: 'Business modules must receive host capabilities as interfaces or ports.',
            },
            {
              group: [
                '@/ai',
                '@/ai/**',
                '@/services',
                '@/services/**',
                '@/fulltext-translate',
                '@/fulltext-translate/**',
                '@/stores',
                '@/stores/**',
                '@/bookshelf',
                '@/bookshelf/**',
                '@/reader',
                '@/reader/**',
                '@/mediaTypes',
                '@/mediaTypes/**',
              ],
              message: 'storage must not import higher-layer modules.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/fileVisitor/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@/hostContext',
              message: 'Business modules must receive host capabilities as interfaces or ports.',
            },
          ],
          patterns: [
            {
              group: ['**/hostContext', '**/hostContext.ts'],
              message: 'Business modules must receive host capabilities as interfaces or ports.',
            },
            {
              group: ['@/reader', '@/reader/**', '@/settings', '@/settings/**'],
              message: 'fileVisitor must not import reader or settings.',
            },
            {
              group: ['@/cache', '@/cache/**', '@/notifier', '@/notifier/**'],
              message: 'fileVisitor must not import cache or notifier.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/mediaTypes/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@/hostContext',
              message: 'Business modules must receive host capabilities as interfaces or ports.',
            },
            {
              name: 'vue',
              message: 'mediaTypes must not import Vue.',
            },
          ],
          patterns: [
            {
              group: ['**/hostContext', '**/hostContext.ts'],
              message: 'Business modules must receive host capabilities as interfaces or ports.',
            },
            {
              group: [
                '@/reader',
                '@/reader/**',
                '@/components/reader-chrome',
                '@/components/reader-chrome/**',
              ],
              message: 'mediaTypes must not import reader or reader-chrome.',
            },
            {
              group: ['@/ai', '@/ai/**', '@/fulltext-translate', '@/fulltext-translate/**'],
              message: 'mediaTypes must not import ai or fulltext-translate.',
            },
            {
              group: ['@/composables', '@/composables/**'],
              message: 'mediaTypes must not import composables.',
            },
            {
              group: ['@/components', '@/components/**'],
              message: 'mediaTypes must not import UI components.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/reader/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@/hostContext',
              message: 'Business modules must receive host capabilities as interfaces or ports.',
            },
          ],
          patterns: [
            {
              group: ['**/hostContext', '**/hostContext.ts'],
              message: 'Business modules must receive host capabilities as interfaces or ports.',
            },
            {
              group: ['@/ai', '@/ai/**', '@/fulltext-translate', '@/fulltext-translate/**'],
              message: 'reader must not import ai or fulltext-translate.',
            },
            {
              group: ['@/tabs', '@/tabs/**', '@/components', '@/components/**'],
              message: 'reader must not import tabs or UI components.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/services/**/*.{ts,vue}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@/hostContext',
              message: 'Business modules must receive host capabilities as interfaces or ports.',
            },
            {
              name: 'vue',
              message: 'services must not import Vue.',
            },
          ],
          patterns: [
            {
              group: ['**/hostContext', '**/hostContext.ts'],
              message: 'Business modules must receive host capabilities as interfaces or ports.',
            },
            {
              group: ['@/ai', '@/ai/**', '@/fulltext-translate', '@/fulltext-translate/**'],
              message: 'services must not import ai or fulltext-translate.',
            },
            {
              group: ['@/components', '@/components/**', '@/app-shell', '@/app-shell/**'],
              message: 'services must not import UI components or app-shell.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/createAppServices.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@/hostContext',
              message: 'Business modules must receive host capabilities as interfaces or ports.',
            },
          ],
          patterns: [
            {
              group: ['**/hostContext', '**/hostContext.ts'],
              message: 'Business modules must receive host capabilities as interfaces or ports.',
            },
            {
              group: ['@/app-shell', '@/app-shell/**'],
              message: 'createAppServices must not import app-shell.',
            },
          ],
        },
      ],
    },
  },
  {
    files: [
      'src/ai/**/*.ts',
      'src/fulltext-translate/**/*.ts',
      'src/cloud/**/*.ts',
      'src/bookshelf/**/*.ts',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@/hostContext',
              message: 'Business modules must receive host capabilities as interfaces or ports.',
            },
          ],
          patterns: [
            {
              group: ['**/hostContext', '**/hostContext.ts'],
              message: 'Business modules must receive host capabilities as interfaces or ports.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/cloud/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@/hostContext',
              message: 'Business modules must receive host capabilities as interfaces or ports.',
            },
            {
              name: 'vue',
              message: 'cloud must not import Vue.',
            },
          ],
          patterns: [
            {
              group: ['**/hostContext', '**/hostContext.ts'],
              message: 'Business modules must receive host capabilities as interfaces or ports.',
            },
            {
              group: ['@/stores', '@/stores/**'],
              message: 'cloud must not import stores.',
            },
            {
              group: ['@/components', '@/components/**', '@/app-shell', '@/app-shell/**', '@/composables', '@/composables/**'],
              message: 'cloud must not import UI components, app-shell, or composables.',
            },
            {
              group: ['@/bookshelf', '@/bookshelf/**', '@/fulltext-translate', '@/fulltext-translate/**'],
              message: 'cloud must not import bookshelf or fulltext-translate.',
            },
            {
              group: ['@/user-center', '@/user-center/**'],
              message: 'cloud must not import user-center.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/bookshelf/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@/hostContext',
              message: 'Business modules must receive host capabilities as interfaces or ports.',
            },
            {
              name: 'vue',
              message: 'bookshelf must not import Vue.',
            },
            {
              name: 'pinia',
              message: 'bookshelf must not import Pinia.',
            },
          ],
          patterns: [
            {
              group: ['**/hostContext', '**/hostContext.ts'],
              message: 'Business modules must receive host capabilities as interfaces or ports.',
            },
            {
              group: ['@/components', '@/components/**', '@/app-shell', '@/app-shell/**'],
              message: 'bookshelf must not import UI components or app-shell.',
            },
            {
              group: [
                '@/stores',
                '@/stores/**',
                '@/fulltext-translate',
                '@/fulltext-translate/**',
                '@/tabs',
                '@/tabs/**',
              ],
              message: 'bookshelf must not import stores, fulltext-translate, or tabs.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/hostPorts.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@/hostContext',
              message: 'Business modules must receive host capabilities as interfaces or ports.',
            },
            {
              name: '@/stores/useBookshelfStore',
              message: 'hostPorts must not import Pinia stores.',
            },
          ],
          patterns: [
            {
              group: ['**/hostContext', '**/hostContext.ts'],
              message: 'Business modules must receive host capabilities as interfaces or ports.',
            },
            {
              group: ['@/stores', '@/stores/**'],
              message: 'hostPorts must not import Pinia stores.',
            },
            {
              group: ['@/composables', '@/composables/**'],
              message: 'hostPorts must not import composables.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/fulltext-translate/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@/hostContext',
              message: 'Business modules must receive host capabilities as interfaces or ports.',
            },
          ],
          patterns: [
            {
              group: ['**/hostContext', '**/hostContext.ts'],
              message: 'Business modules must receive host capabilities as interfaces or ports.',
            },
            {
              group: ['@/components', '@/components/**', '@/app-shell', '@/app-shell/**', '@/composables', '@/composables/**'],
              message: 'fulltext-translate must not import UI components, app-shell, or composables.',
            },
            {
              group: ['@/bookshelf', '@/bookshelf/**'],
              message: 'fulltext-translate must not import bookshelf.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/ai/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@/hostContext',
              message: 'Business modules must receive host capabilities as interfaces or ports.',
            },
            {
              name: 'vue',
              message: 'ai must not import Vue.',
            },
          ],
          patterns: [
            {
              group: ['**/hostContext', '**/hostContext.ts'],
              message: 'Business modules must receive host capabilities as interfaces or ports.',
            },
            {
              group: [
                '@/bookshelf',
                '@/bookshelf/**',
                '@/fulltext-translate',
                '@/fulltext-translate/**',
                '@/components',
                '@/components/**',
                '@/app-shell',
                '@/app-shell/**',
                '@/tabs',
                '@/tabs/**',
              ],
              message: 'ai must not import bookshelf, fulltext-translate, UI components, app-shell, or tabs.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/export/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'vue',
              message: 'export must not import Vue.',
            },
          ],
          patterns: [
            {
              group: ['@/stores', '@/stores/**'],
              message: 'export must not import stores.',
            },
            {
              group: ['@/components', '@/components/**'],
              message: 'export must not import UI components.',
            },
          ],
        },
      ],
    },
  },
  {
    files: [
      'src/user/**/*.ts',
      'src/updater/**/*.ts',
      'src/privacy/**/*.ts',
      'src/app-review/**/*.ts',
      'src/window/**/*.ts',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@/hostContext',
              message: 'Business modules must receive host capabilities as interfaces or ports.',
            },
            {
              name: 'vue',
              message: 'Domain modules must not import Vue.',
            },
          ],
          patterns: [
            {
              group: ['**/hostContext', '**/hostContext.ts'],
              message: 'Business modules must receive host capabilities as interfaces or ports.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/tabs/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@/hostContext',
              message: 'Business modules must receive host capabilities as interfaces or ports.',
            },
            {
              name: 'vue',
              message: 'tabs must not import Vue.',
            },
          ],
          patterns: [
            {
              group: ['**/hostContext', '**/hostContext.ts'],
              message: 'Business modules must receive host capabilities as interfaces or ports.',
            },
            {
              group: ['@/components', '@/components/**'],
              message: 'tabs must not import UI components.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/user-center/**/*.ts', 'src/app-shell/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@/hostContext',
              message: 'Business modules must receive host capabilities as interfaces or ports.',
            },
            {
              name: 'vue',
              message: 'Domain modules must not import Vue.',
            },
          ],
          patterns: [
            {
              group: ['**/hostContext', '**/hostContext.ts'],
              message: 'Business modules must receive host capabilities as interfaces or ports.',
            },
            {
              group: ['@/components', '@/components/**'],
              message: 'Domain modules must not import UI components.',
            },
          ],
        },
      ],
    },
  },
)
