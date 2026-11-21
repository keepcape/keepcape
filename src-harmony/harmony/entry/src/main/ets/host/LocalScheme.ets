import { webview, WebNetErrorList } from '@kit.ArkWeb'
import { AppWindowHost } from './AppWindowHost'

const LOCAL_PREFIX = 'https://localhost'
const RAW_ROOT = 'www'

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

const fail = (handler: webview.WebResourceHandler): void => {
  const response = new webview.WebSchemeHandlerResponse()
  response.setNetErrorCode(WebNetErrorList.NET_OK)
  response.setStatus(404)
  response.setStatusText('Not Found')
  response.setMimeType('text/plain')
  handler.didReceiveResponse(response)
  handler.didFinish()
}

export const installLocalScheme = (controller: webview.WebviewController): void => {
  const schemeHandler = new webview.WebSchemeHandler()
  schemeHandler.onRequestStart((request: webview.WebSchemeHandlerRequest, resourceHandler: webview.WebResourceHandler) => {
    const path = requestPath(request.getRequestUrl())
    if (path === undefined) {
      return false
    }
    const context = AppWindowHost.abilityContext
    if (!context) {
      fail(resourceHandler)
      return true
    }
    const relative = `${RAW_ROOT}${path}`
    let bytes: Uint8Array
    try {
      bytes = context.resourceManager.getRawFileContentSync(relative)
    } catch (_error) {
      fail(resourceHandler)
      return true
    }
    const response = new webview.WebSchemeHandlerResponse()
    response.setNetErrorCode(WebNetErrorList.NET_OK)
    response.setStatus(200)
    response.setStatusText('OK')
    response.setMimeType(mimeType(path))
    response.setEncoding('utf-8')
    const body = new Uint8Array(bytes.byteLength)
    body.set(bytes)
    resourceHandler.didReceiveResponse(response)
    resourceHandler.didReceiveResponseBody(body.buffer)
    resourceHandler.didFinish()
    return true
  })
  schemeHandler.onRequestStop((_request: webview.WebSchemeHandlerRequest) => {
  })
  controller.setWebSchemeHandler('https', schemeHandler)
}
