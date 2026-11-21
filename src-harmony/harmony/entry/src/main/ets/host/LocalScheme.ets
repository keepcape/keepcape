import { hilog } from '@kit.PerformanceAnalysisKit'
import { webview, WebNetErrorList } from '@kit.ArkWeb'
import { AppWindowHost } from './AppWindowHost'

const DOMAIN = 0x4B43
const TAG = 'KeepcapeWeb'
const LOCAL_PREFIX = 'https://localhost'
const RAW_ROOT = 'www'

class ThrownError {
  code: number = 0
  message: string = ''
}

export const errorText = (error: Object): string => {
  try {
    const thrown = error as ThrownError
    if (thrown.message.length > 0) {
      return `${thrown.code} ${thrown.message}`
    }
  } catch (_error) {
  }
  return 'request failed'
}

export const logWebError = (message: string): void => {
  hilog.error(DOMAIN, TAG, '%{public}s', message)
}

export const logWebInfo = (message: string): void => {
  hilog.info(DOMAIN, TAG, '%{public}s', message)
}

const mimeType = (path: string): string => {
  const lower = path.toLowerCase()
  if (lower.endsWith('.html')) {
    return 'text/html'
  }
  if (lower.endsWith('.js') || lower.endsWith('.mjs')) {
    return 'text/javascript'
  }
  if (lower.endsWith('.css')) {
    return 'text/css'
  }
  if (lower.endsWith('.json')) {
    return 'application/json'
  }
  if (lower.endsWith('.svg')) {
    return 'image/svg+xml'
  }
  if (lower.endsWith('.png')) {
    return 'image/png'
  }
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) {
    return 'image/jpeg'
  }
  if (lower.endsWith('.webp')) {
    return 'image/webp'
  }
  if (lower.endsWith('.wasm')) {
    return 'application/wasm'
  }
  if (lower.endsWith('.woff2')) {
    return 'font/woff2'
  }
  if (lower.endsWith('.woff')) {
    return 'font/woff'
  }
  if (lower.endsWith('.ttf')) {
    return 'font/ttf'
  }
  if (lower.endsWith('.ico')) {
    return 'image/x-icon'
  }
  return 'application/octet-stream'
}

const requestPath = (url: string): string | undefined => {
  const withoutQuery = url.split('?')[0].split('#')[0]
  if (withoutQuery !== LOCAL_PREFIX && !withoutQuery.startsWith(`${LOCAL_PREFIX}/`) &&
    !withoutQuery.startsWith(`${LOCAL_PREFIX}:`)) {
    return undefined
  }
  const schemeEnd = withoutQuery.indexOf('://')
  const pathStart = withoutQuery.indexOf('/', schemeEnd + 3)
  const rawPath = pathStart >= 0 ? withoutQuery.substring(pathStart) : '/'
  let decoded = rawPath
  try {
    decoded = decodeURIComponent(rawPath)
  } catch (_error) {
    return undefined
  }
  if (decoded.includes('..')) {
    return undefined
  }
  if (decoded.endsWith('/')) {
    return '/index.html'
  }
  const leaf = decoded.substring(decoded.lastIndexOf('/') + 1)
  if (leaf.length === 0 || !leaf.includes('.')) {
    return '/index.html'
  }
  return decoded
}

const finish = (handler: webview.WebResourceHandler): void => {
  try {
    handler.didFinish()
  } catch (error) {
    logWebError(`finish response failed: ${errorText(error)}`)
  }
}

const beginResponse = (
  handler: webview.WebResourceHandler,
  status: number,
  statusText: string,
  mime: string,
  byteLength: number,
): void => {
  const response = new webview.WebSchemeHandlerResponse()
  response.setNetErrorCode(WebNetErrorList.NET_OK)
  response.setStatus(status)
  response.setStatusText(statusText)
  response.setMimeType(mime)
  response.setEncoding('utf-8')
  response.setHeaderByName('Content-Length', byteLength.toString(), true)
  handler.didReceiveResponse(response)
}

export const installLocalScheme = (controller: webview.WebviewController): void => {
  const schemeHandler = new webview.WebSchemeHandler()
  schemeHandler.onRequestStart((request: webview.WebSchemeHandlerRequest, resourceHandler: webview.WebResourceHandler) => {
    const url = request.getRequestUrl()
    const path = requestPath(url)
    if (path === undefined) {
      return false
    }
    let responded = false
    try {
      const context = AppWindowHost.abilityContext
      if (!context) {
        logWebError(`missing ability context for ${url}`)
        beginResponse(resourceHandler, 404, 'Not Found', 'text/plain', 0)
        responded = true
        resourceHandler.didReceiveResponseBody(new ArrayBuffer(0))
      } else {
        const relative = `${RAW_ROOT}${path}`
        const bytes = context.resourceManager.getRawFileContentSync(relative)
        const copy = new Uint8Array(bytes.byteLength)
        copy.set(bytes)
        beginResponse(resourceHandler, 200, 'OK', mimeType(path), copy.byteLength)
        responded = true
        resourceHandler.didReceiveResponseBody(copy.buffer)
      }
    } catch (error) {
      logWebError(`read ${url} failed: ${errorText(error)}`)
      if (!responded) {
        try {
          beginResponse(resourceHandler, 404, 'Not Found', 'text/plain', 0)
          resourceHandler.didReceiveResponseBody(new ArrayBuffer(0))
        } catch (sendError) {
          logWebError(`404 for ${url} failed: ${errorText(sendError)}`)
        }
      }
    } finally {
      finish(resourceHandler)
    }
    return true
  })
  schemeHandler.onRequestStop((_request: webview.WebSchemeHandlerRequest) => {
  })
  controller.setWebSchemeHandler('https', schemeHandler)
}
