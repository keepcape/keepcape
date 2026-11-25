import {
  InAppBrowser,
  iOSAnimation,
  iOSViewStyle,
  ToolbarPosition,
} from '@capacitor/inappbrowser'
import type { IUrlOpener } from '@/urlHandlers/IUrlOpener'

export class NativeUrlOpener implements IUrlOpener {
  get isBrowser() {
    return true
  }

  openUrl = async (url: string) => {
    const target = url.trim()
    if (!target) {
      return
    }
    if (!/^https?:/i.test(target)) {
      window.open(target, '_blank', 'noopener,noreferrer')
      return
    }
    await InAppBrowser.openInWebView({
      url: target,
      options: {
        showURL: true,
        showToolbar: true,
        showNavigationButtons: true,
        clearCache: true,
        clearSessionCache: true,
        mediaPlaybackRequiresUserAction: false,
        closeButtonText: 'Back',
        toolbarPosition: ToolbarPosition.TOP,
        leftToRight: false,
        customWebViewUserAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
        android: {
          allowZoom: false,
          hardwareBack: true,
          pauseMedia: true,
        },
        iOS: {
          allowOverScroll: true,
          enableViewportScale: false,
          allowInLineMediaPlayback: true,
          surpressIncrementalRendering: true,
          viewStyle: iOSViewStyle.FULL_SCREEN,
          animationEffect: iOSAnimation.FLIP_HORIZONTAL,
          allowsBackForwardNavigationGestures: true,
        },
      },
    })
  }
}
