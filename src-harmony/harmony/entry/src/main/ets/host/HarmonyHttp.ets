import { BusinessError } from '@kit.BasicServicesKit'
import { rcp } from '@kit.RemoteCommunicationKit'
import { fileIo } from '@kit.CoreFileKit'
import { util } from '@kit.ArkTS'

const STORE_THRESHOLD = 4096
const BODY_RETURN_LIMIT = 4 * 1024 * 1024

export class HttpCallArgs {
  url: string = ''
  data: string = ''
  httpMethod: string = ''
  headers: string = ''
  responseType: string = ''
  rangeStart: number = 0
  timeout: number = 0
  requestId: string = ''
}

export class HttpBridgeResult {
  status: number = 0
  headers: string = ''
  body: string = ''
  binary: boolean = false
  storedBytes: number = 0
}

const sessions = new Map<string, rcp.Session>()
const aborted = new Set<string>()

const textOf = (value: string): string => {
  if (value == null) {
    return ''
  }
  return value
}

const errorText = (error: Object): string => {
  if (error instanceof Error && error.message.length > 0) {
    return error.message
  }
  const business = error as BusinessError
  if (business.message != null && business.message.length > 0) {
    return business.message
  }
  return 'HTTP error'
}

const exactBytes = (bytes: Uint8Array): Uint8Array => {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy
}

const encodeBase64 = (bytes: Uint8Array): string => {
  if (bytes.byteLength === 0) {
    return ''
  }
  const helper = new util.Base64Helper()
  return helper.encodeToStringSync(exactBytes(bytes))
}

const decodeText = (bytes: Uint8Array): string => {
  if (bytes.byteLength === 0) {
    return ''
  }
  const decoder = util.TextDecoder.create('utf-8', { ignoreBOM: true })
  return decoder.decodeToString(exactBytes(bytes))
}

const bodyBytes = (body: Object | undefined): Uint8Array => {
  if (body == null) {
    return new Uint8Array(0)
  }
  if (body instanceof Uint8Array) {
    return body
  }
  if (body instanceof ArrayBuffer) {
    return new Uint8Array(body)
  }
  if (typeof body === 'string') {
    if (body.length === 0) {
      return new Uint8Array(0)
    }
    return util.TextEncoder.create('utf-8').encodeInto(body)
  }
  return new Uint8Array(0)
}

class HeaderReader {
  get(name: string): string | string[] | undefined {
    return undefined
  }
}

const headerField = (headers: Object | undefined, name: string): string => {
  if (headers == null) {
    return ''
  }
  const reader = headers as HeaderReader
  if (typeof reader.get !== 'function') {
    return ''
  }
  const value = reader.get(name)
  if (typeof value === 'string') {
    return value
  }
  if (value != null && value.length > 0 && typeof value[0] === 'string') {
    return value[0]
  }
  return ''
}

const headerText = (headers: Object | undefined): string => {
  let text = '{}'
  if (headers != null) {
    try {
      const encoded = JSON.stringify(headers)
      if (encoded != null && encoded.length > 0) {
        text = encoded
      }
    } catch (_error) {
      text = '{}'
    }
  }
  const location = headerField(headers, 'location')
  const contentRange = headerField(headers, 'content-range')
  if (location.length === 0 && contentRange.length === 0) {
    return text
  }
  if (text.indexOf('ocation') >= 0 && text.indexOf('ontent-range') >= 0) {
    return text
  }
  if (text === '{}') {
    let merged = '{'
    if (location.length > 0) {
      merged += `"location":${JSON.stringify(location)}`
    }
    if (contentRange.length > 0) {
      if (merged.length > 1) {
        merged += ','
      }
      merged += `"content-range":${JSON.stringify(contentRange)}`
    }
    return `${merged}}`
  }
  return text
}

const parentPath = (path: string): string => {
  const slash = path.lastIndexOf('/')
  if (slash <= 0) {
    return ''
  }
  return path.substring(0, slash)
}

const ensureDirectory = (path: string): void => {
  if (path.length === 0) {
    return
  }
  try {
    const stat = fileIo.statSync(path)
    if (stat.isDirectory()) {
      return
    }
  } catch (_error) {
  }
  fileIo.mkdirSync(path, true)
}

const writeAt = (path: string, offset: number, bytes: Uint8Array, truncate: boolean): void => {
  ensureDirectory(parentPath(path))
  const mode = truncate
    ? fileIo.OpenMode.CREATE | fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.TRUNC
    : fileIo.OpenMode.CREATE | fileIo.OpenMode.READ_WRITE
  const opened = fileIo.openSync(path, mode)
  try {
    if (!truncate && offset > 0) {
      fileIo.lseek(opened.fd, offset, fileIo.WhenceType.SEEK_SET)
    }
    const payload = exactBytes(bytes)
    fileIo.writeSync(opened.fd, payload.buffer, { length: payload.byteLength })
  } finally {
    fileIo.closeSync(opened)
  }
}

const wantsText = (responseType: string): boolean => {
  return responseType !== 'arraybuffer' && responseType !== 'blob' && responseType !== 'stream'
}

const isRedirect = (status: number): boolean => status >= 300 && status < 400

/**
 * NetworkKit's http client follows redirects internally, so each hop cannot adjust
 * User-Agent and Authorization. This session leaves redirects to the JavaScript client.
 */
const openSession = (timeout: number): rcp.Session => {
  const configuration: rcp.SessionConfiguration = {
    requestConfiguration: {
      transfer: {
        autoRedirect: false,
        timeout: {
          connectMs: timeout,
          transferMs: timeout,
        },
      },
    },
  }
  return rcp.createSession(configuration)
}

export const abortHarmonyHttp = (requestId: string): void => {
  const id = textOf(requestId)
  if (id.length === 0) {
    return
  }
  aborted.add(id)
  const session = sessions.get(id)
  if (!session) {
    return
  }
  try {
    session.close()
  } catch (_error) {
  }
}

export const requestHarmonyHttp = async (args: HttpCallArgs, storePath: string): Promise<HttpBridgeResult> => {
  const requestId = textOf(args.requestId)
  const timeout = args.timeout > 0 ? args.timeout : 60000
  const url = textOf(args.url)
  if (url.length === 0) {
    throw new Error('HTTP error')
  }
  if (requestId.length > 0 && aborted.has(requestId)) {
    aborted.delete(requestId)
    throw new Error('The operation was aborted.')
  }
  const session = openSession(timeout)
  if (requestId.length > 0) {
    sessions.set(requestId, session)
  }
  try {
    const post = textOf(args.httpMethod) === 'POST'
    const request = post ? new rcp.Request(url, 'POST') : new rcp.Request(url, 'GET')
    const headerJson = textOf(args.headers)
    if (headerJson.length > 0) {
      request.headers = JSON.parse(headerJson) as rcp.RequestHeaders
    }
    const data = textOf(args.data)
    if (post && data.length > 0) {
      request.content = data
    }
    const response = await session.fetch(request)
    const bridge = new HttpBridgeResult()
    bridge.status = response.statusCode
    bridge.headers = headerText(response.headers as Object)
    let bytes = new Uint8Array(0)
    if (response.body != null) {
      bytes = bodyBytes(response.body as Object)
    }
    const rangeStart = args.rangeStart >= 0 ? Math.floor(args.rangeStart) : 0
    if (!isRedirect(bridge.status) && storePath.length > 0 && bytes.byteLength > STORE_THRESHOLD) {
      const partial = bridge.status === 206
      writeAt(storePath, partial ? rangeStart : 0, bytes, !partial || rangeStart === 0)
      bridge.storedBytes = bytes.byteLength
      bridge.binary = true
      return bridge
    }
    if (bytes.byteLength > BODY_RETURN_LIMIT) {
      throw new Error(`HTTP error! status: ${bridge.status},message: response is too large`)
    }
    if (wantsText(textOf(args.responseType)) && storePath.length === 0) {
      bridge.body = decodeText(bytes)
      bridge.binary = false
      return bridge
    }
    bridge.body = encodeBase64(bytes)
    bridge.binary = true
    return bridge
  } catch (error) {
    const caught = error as Object
    if (requestId.length > 0 && aborted.has(requestId)) {
      throw new Error('The operation was aborted.')
    }
    const message = errorText(caught)
    if (message === 'The operation was aborted.' || message.indexOf('HTTP error') === 0) {
      throw new Error(message)
    }
    throw new Error(message.length > 0 ? message : 'HTTP error')
  } finally {
    if (requestId.length > 0) {
      sessions.delete(requestId)
      aborted.delete(requestId)
    }
    try {
      session.close()
    } catch (_error) {
    }
  }
}
