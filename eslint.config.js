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
      'src/sdk/Sdk.ts',
      'src/sdk/index.ts',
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
)
