import { describe, expect, it } from 'vitest'
import type { IDevice } from '@foxycape/core/kernal'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import { SimpleLocale } from '@/i18n/SimpleLocale'

const createMockDevice = (language = 'zh-cn'): IDevice => ({
  getModel: () => 'test',
  getDeviceType: () => 'desktop',
  getInfo: () => ({}) as ReturnType<IDevice['getInfo']>,
  getId: () => 'device-id',
  getOS: () => 'windows',
  getOSVersion: () => '10',
  getArch: () => 'x64',
  getLanguage: () => language,
  getOSThemeName: () => 'light',
})

const createMockHttpClient = (files: Record<string, unknown>): IHttpClient => ({
  get: async () => ({}),
  post: async () => ({}),
  getConfig: async (urls, defaultValue) => {
    for (const url of urls) {
      if (url in files) {
        return files[url] as typeof defaultValue
      }
    }
    return defaultValue
  },
})

const localeFiles = {
  'locales/supported_languages.json': [
    { code: 'zh-cn', title: '简体中文' },
    { code: 'en-us', title: 'English' },
  ],
  'locales/zh-cn.json': {
    'app.language': '语言',
    'app.theme': '主题',
  },
  'locales/en-us.json': {
    'app.language': 'Language',
    'app.theme': 'Theme',
  },
}

describe('SimpleLocale', () => {
  it('reloads translation resources when the language changes', async () => {
    const locale = new SimpleLocale(createMockDevice('zh-cn'), createMockHttpClient(localeFiles))
    const languages: string[] = []
    locale.onLanguageChange((language) => {
      languages.push(language)
    })

    await locale.changeLanguage('zh-cn')
    expect(locale.getCurrentLanguage()).toBe('zh-cn')
    expect(locale.getText('app.language', 'Language')).toBe('语言')

    await locale.changeLanguage('en-us')
    expect(locale.getCurrentLanguage()).toBe('en-us')
    expect(locale.getText('app.language', 'Language')).toBe('Language')
    expect(locale.getText('app.theme', 'Theme')).toBe('Theme')
    expect(languages).toEqual(['zh-cn', 'en-us'])
  })

  it('applies a persisted language after the device language was loaded first', async () => {
    const locale = new SimpleLocale(createMockDevice('zh-cn'), createMockHttpClient(localeFiles))

    await locale.changeLanguage('zh-cn')
    expect(locale.getText('app.language', 'Language')).toBe('语言')

    await locale.changeLanguage('en-us')
    expect(locale.getCurrentLanguage()).toBe('en-us')
    expect(locale.getText('app.language', 'Language')).toBe('Language')
  })
})
