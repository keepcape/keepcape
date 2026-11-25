import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NativeUrlOpener } from '../../src-capacitor/src/NativeUrlOpener'

const { openInWebView } = vi.hoisted(() => ({
  openInWebView: vi.fn(async () => undefined),
}))

vi.mock('@capacitor/inappbrowser', () => ({
  InAppBrowser: {
    openInWebView,
  },
  ToolbarPosition: { TOP: 'TOP' },
  iOSViewStyle: { FULL_SCREEN: 'FULL_SCREEN' },
  iOSAnimation: { FLIP_HORIZONTAL: 'FLIP_HORIZONTAL' },
}))

describe('NativeUrlOpener', () => {
  beforeEach(() => {
    openInWebView.mockClear()
  })

  it('opens an http page in the in-app browser', async () => {
    await new NativeUrlOpener().openUrl(' https://github.com/keepcape/keepcape/issues ')

    expect(openInWebView).toHaveBeenCalledTimes(1)
    expect(openInWebView.mock.calls[0]?.[0]).toMatchObject({
      url: 'https://github.com/keepcape/keepcape/issues',
    })
  })

  it('opens a mailto address outside the in-app browser', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null)

    await new NativeUrlOpener().openUrl('mailto:company@tiefeiying.com')

    expect(openInWebView).not.toHaveBeenCalled()
    expect(open).toHaveBeenCalledWith(
      'mailto:company@tiefeiying.com',
      '_blank',
      'noopener,noreferrer',
    )
    open.mockRestore()
  })
})
