import { AppWindowHost } from './AppWindowHost'
import { isExternalWebUrl } from './BrowserUrl'

class BackPayload {
  canGoBack: boolean = false
}

const restoreExternalPage = (): boolean => {
  const controller = AppWindowHost.controller
  if (!controller) {
    return false
  }
  let current = ''
  try {
    current = controller.getUrl()
  } catch (_error) {
    return false
  }
  if (!isExternalWebUrl(current)) {
    return false
  }
  try {
    if (controller.accessBackward()) {
      controller.backward()
    }
  } catch (_error) {
  }
  return true
}

/** One system back press from the navigation page. */
export const dispatchSystemBack = (): boolean => {
  if (AppWindowHost.oauthPage.consumeBack()) {
    return true
  }
  if (restoreExternalPage()) {
    return true
  }
  if (!AppWindowHost.controller || !AppWindowHost.attached) {
    return false
  }
  const back = new BackPayload()
  AppWindowHost.emit('back', back)
  return true
}
