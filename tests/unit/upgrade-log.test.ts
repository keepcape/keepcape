import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ResponseCode } from '@/network/ApiConstants'
import { selectLinuxAppPackageHref } from '@/updater/appPackageHref'
import {
  readConfirmedVersion,
  readOfferedUpgradeVersion,
  UPGRADE_CONFIRMED_VERSION_KEY,
  writeConfirmedVersion,
  writeOfferedUpgradeVersion,
} from '@/updater/upgradeConfirmedVersion'
import {
  canShowUpgradePopup,
  fetchUpgradeLogs,
  hasUnconfirmedUpgrade,
  isChineseUiLanguage,
  limitUnreadLogs,
  logsNewerThan,
  newestUpgradeVersion,
  linkifyUpgradeLine,
  parseUpgradeLogPayload,
  parseUpgradeLogs,
  protectUpgradeUrls,
  shouldMachineTranslateUpgradeLogs,
  resetUpgradeLogTranslationCache,
  restoreUpgradeUrls,
  splitUpgradeLines,
  toVersionNumber,
  translateUpgradeLogs,
  UPGRADE_LIST_COUNT,
} from '@/updater/upgradeLog'

describe('toVersionNumber', () => {
  it('strips dots like the legacy server VersionNumber', () => {
    expect(toVersionNumber('1.0.0')).toBe(100)
    expect(toVersionNumber('1.9.7')).toBe(197)
    expect(toVersionNumber('1.10.0')).toBe(1100)
    expect(toVersionNumber('')).toBe(0)
    expect(toVersionNumber(undefined)).toBe(0)
  })
})

describe('logsNewerThan', () => {
  const logs = [
    { version: '2.3.0', contents: 'current' },
    { version: '2.4.0', contents: 'next' },
  ]

  it('keeps only versions above the installed app', () => {
    expect(logsNewerThan(logs, '2.3.0')).toEqual([{ version: '2.4.0', contents: 'next' }])
    expect(newestUpgradeVersion(logsNewerThan(logs, '2.3.0'))).toBe('2.4.0')
    expect(logsNewerThan(logs, '2.4.0')).toEqual([])
  })
})

describe('selectLinuxAppPackageHref', () => {
  const packages = [
    { platform: 'linux', group: 'deb', arch: 'x64', href: 'https://example.com/deb-x64' },
    { platform: 'linux', group: 'rpm', arch: 'arm64', href: 'https://example.com/rpm-arm64' },
  ]

  it('matches format and architecture', () => {
    expect(selectLinuxAppPackageHref(packages, 'rpm', 'arm64')).toBe('https://example.com/rpm-arm64')
  })

  it('falls back to the download page when nothing matches', () => {
    expect(selectLinuxAppPackageHref(packages, 'deb', 'arm64')).toBe('https://www.keepcape.com/download')
  })
})

describe('hasUnconfirmedUpgrade', () => {
  it('treats an empty confirmed version as unread', () => {
    expect(hasUnconfirmedUpgrade('1.0.0', '')).toBe(true)
    expect(hasUnconfirmedUpgrade('__LHX_READER_VERSION__', '')).toBe(true)
    expect(hasUnconfirmedUpgrade('', '')).toBe(false)
  })

  it('does not offer a popup when the confirmed version is current or newer', () => {
    expect(hasUnconfirmedUpgrade('1.0.0', '1.0.0')).toBe(false)
    expect(hasUnconfirmedUpgrade('1.0.0', '1.2.0')).toBe(false)
  })

  it('offers a popup when the current version is newer', () => {
    expect(hasUnconfirmedUpgrade('1.2.0', '1.0.0')).toBe(true)
  })
})

describe('canShowUpgradePopup', () => {
  it('only allows the home view without a blocking overlay', () => {
    expect(canShowUpgradePopup({ view: 'home', isBlocked: false })).toBe(true)
    expect(canShowUpgradePopup({ view: 'workspace', isBlocked: false })).toBe(false)
    expect(canShowUpgradePopup({ view: 'home', isBlocked: true })).toBe(false)
  })
})

describe('upgrade url helpers', () => {
  it('protects and restores http(s) urls', () => {
    const source = 'Added search\nSee https://github.com/foxycape/core/issues/12 for details.'
    const protectedText = protectUpgradeUrls(source)
    expect(protectedText.text).not.toContain('https://')
    expect(protectedText.urls).toEqual(['https://github.com/foxycape/core/issues/12'])
    expect(restoreUpgradeUrls(protectedText.text, protectedText.urls)).toBe(source)
  })

  it('linkifies urls in a line', () => {
    expect(linkifyUpgradeLine('See https://example.com/a now')).toEqual([
      { type: 'text', text: 'See ' },
      { type: 'link', href: 'https://example.com/a', text: 'https://example.com/a' },
      { type: 'text', text: ' now' },
    ])
  })

  it('splits contents into non-empty lines', () => {
    expect(splitUpgradeLines('one\n\n two \r\nthree')).toEqual(['one', 'two', 'three'])
  })
})

describe('parseUpgradeLogs', () => {
  it('reads the modern list payload', () => {
    expect(
      parseUpgradeLogs(
        [
          { version: '1.0.1', contents: 'Fix search', createTime: '2026-09-01T00:00:00Z' },
        ],
        '1.0.0',
      ),
    ).toEqual([
      { version: '1.0.1', contents: 'Fix search', createTime: '2026-09-01T00:00:00Z' },
    ])
  })

  it('wraps the legacy single-object payload', () => {
    expect(
      parseUpgradeLogs({ content: 'First release', createDate: '2026-09-01T00:00:00Z' }, '1.0.0'),
    ).toEqual([{ version: '1.0.0', contents: 'First release', createTime: '2026-09-01T00:00:00Z' }])
  })
})

describe('parseUpgradeLogPayload', () => {
  it('reads the wrapped payload without a per-item translate state', () => {
    expect(
      parseUpgradeLogPayload(
        {
          translateState: 'yes',
          upgrades: [{ version: '2.2.9', contents: 'Hello', createTime: '2026-11-01T00:00:00Z' }],
        },
        '2.2.9',
      ),
    ).toEqual({
      logs: [{ version: '2.2.9', contents: 'Hello', createTime: '2026-11-01T00:00:00Z' }],
      translateState: 'yes',
    })
  })

  it('keeps the original list when the server did not wrap it', () => {
    expect(
      parseUpgradeLogPayload([{ version: '1.0.0', contents: 'Hello' }], '1.0.0'),
    ).toEqual({
      logs: [{ version: '1.0.0', contents: 'Hello' }],
      translateState: '',
    })
  })
})

describe('shouldMachineTranslateUpgradeLogs', () => {
  it('skips local translation only when the server already translated the batch', () => {
    expect(shouldMachineTranslateUpgradeLogs('yes')).toBe(false)
    expect(shouldMachineTranslateUpgradeLogs('YES')).toBe(false)
    expect(shouldMachineTranslateUpgradeLogs('no')).toBe(true)
    expect(shouldMachineTranslateUpgradeLogs('')).toBe(true)
  })
})

describe('limitUnreadLogs', () => {
  it('keeps only the latest item on first install', () => {
    const logs = [
      { version: '1.0.2', contents: 'c' },
      { version: '1.0.1', contents: 'b' },
    ]
    expect(limitUnreadLogs(logs, '')).toEqual([{ version: '1.0.2', contents: 'c' }])
    expect(limitUnreadLogs(logs, '1.0.0')).toEqual(logs)
  })
})

describe('isChineseUiLanguage', () => {
  it('skips machine translation for Chinese UI locales', () => {
    expect(isChineseUiLanguage('zh-CN')).toBe(true)
    expect(isChineseUiLanguage('zh_cn')).toBe(true)
    expect(isChineseUiLanguage('en-US')).toBe(false)
  })
})

describe('translateUpgradeLogs', () => {
  afterEach(() => {
    resetUpgradeLogTranslationCache()
  })

  it('skips translation for Chinese UI and caches other languages', async () => {
    const logs = [{ version: '1.0.0', contents: '新增搜索 https://example.com/x' }]
    const zh = await translateUpgradeLogs(logs, 'zh-CN', {
      translate: async () => {
        throw new Error('should not translate')
      },
    })
    expect(zh).toEqual(logs)

    const translate = vi.fn(async (_to: string, texts: string[]) =>
      texts.map((text) => `EN ${text}`),
    )
    const first = await translateUpgradeLogs(logs, 'en-US', { translate })
    expect(first[0]?.contents).toBe('EN 新增搜索 https://example.com/x')
    expect(translate).toHaveBeenCalledTimes(1)
    const second = await translateUpgradeLogs(logs, 'en-US', { translate })
    expect(second[0]?.contents).toBe('EN 新增搜索 https://example.com/x')
    expect(translate).toHaveBeenCalledTimes(1)
  })

  it('keeps the original text when translation fails', async () => {
    const logs = [{ version: '1.0.0', contents: '新增搜索' }]
    const result = await translateUpgradeLogs(logs, 'en-US', {
      translate: async () => {
        throw new Error('offline')
      },
    })
    expect(result).toEqual(logs)
  })
})

describe('fetchUpgradeLogs', () => {
  it('requests the latest list with count', async () => {
    const post = vi.fn(async () => ({
      success: true,
      data: [{ version: '1.0.0', contents: 'Hello' }],
    }))
    const logs = await fetchUpgradeLogs({ post } as never, {
      mode: 'latest',
      displayLanguage: 'en-US',
      version: '1.0.0',
    })
    expect(post).toHaveBeenCalledWith('/reader/upgrade/log', {
      version: '1.0.0',
      displayLanguage: 'en-US',
      minVersion: '1.0.0',
      showTranslateState: true,
      count: UPGRADE_LIST_COUNT,
    })
    expect(logs).toEqual({
      logs: [{ version: '1.0.0', contents: 'Hello' }],
      translateState: '',
    })
  })

  it('requests unread logs without count and treats NoRecord as empty', async () => {
    const post = vi.fn(async () => ({ success: false, code: ResponseCode.NoRecord }))
    const logs = await fetchUpgradeLogs({ post } as never, {
      mode: 'unread',
      displayLanguage: 'zh-CN',
      version: '1.0.0',
      minVersion: '1.0.0',
    })
    expect(post).toHaveBeenCalledWith('/reader/upgrade/log', {
      version: '1.0.0',
      displayLanguage: 'zh-CN',
      minVersion: '1.0.0',
      showTranslateState: true,
    })
    expect(logs).toEqual({ logs: [], translateState: '' })
  })

  it('reads translateState from the wrapped payload', async () => {
    const post = vi.fn(async () => ({
      success: true,
      data: {
        translateState: 'yes',
        upgrades: [{ version: '2.2.9', contents: 'Translated' }],
      },
    }))
    const logs = await fetchUpgradeLogs({ post } as never, {
      mode: 'unread',
      displayLanguage: 'en-us',
      version: '2.2.9',
      minVersion: '2.2.8',
    })
    expect(logs).toEqual({
      logs: [{ version: '2.2.9', contents: 'Translated' }],
      translateState: 'yes',
    })
  })
})

const memoryLocalStorage = () => {
  const store = new Map<string, string>()
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value)
    },
    removeItem: (key: string) => {
      store.delete(key)
    },
  }
}

describe('confirmed version storage', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryLocalStorage())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('reads and writes the local confirmed version', () => {
    expect(readConfirmedVersion()).toBe('')
    writeConfirmedVersion('1.0.0')
    expect(readConfirmedVersion()).toBe('1.0.0')
    expect(localStorage.getItem(UPGRADE_CONFIRMED_VERSION_KEY)).toBe('1.0.0')
  })

  it('remembers an offered remote version separately from the installed version', () => {
    writeOfferedUpgradeVersion('2.4.0')
    expect(readOfferedUpgradeVersion()).toBe('2.4.0')
    expect(readConfirmedVersion()).toBe('')
  })
})
