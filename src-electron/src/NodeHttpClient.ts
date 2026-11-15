import { WebContents } from "electron";
import { parseContentRange } from "@foxycape/core/kernal/network/contentRange";
import { headersForRedirectHop, redirectTarget } from "../../src/network/httpRedirect";

const MAX_REDIRECTS = 5

const createAbortError = () => {
    const error = new Error('The operation was aborted.')
    error.name = 'AbortError'
    return error
}

export class NodeHttpClient {
    constructor(public webContents: WebContents) {

    }
    private abortControllerMap = new Map<string, AbortController>();
    async abort(url: string): Promise<void> {
        const abortController = this.abortControllerMap.get(url)
        if (abortController) {
            abortController.abort();
        }
    }
    async get(url: string, options?: any): Promise<any> {
        // console.log('url', url)
        const config: RequestInit = {};
        if (options?.headers) {
            config.headers = options.headers;
        }
        config.method = "get"
        // config.mode="no-cors"
        if (options?.abortController) {
            const abortController = new AbortController();
            config.signal = abortController.signal;
            this.abortControllerMap.set(url, abortController)
        }
        let response: Response
        try {
            response = await fetch(url, config)
        } catch (error) {
            this.abortControllerMap.delete(url)
            throw error
        }
        if (!response.ok) {
            this.abortControllerMap.delete(url)
            await throwIfHttpFailed(response)
        }

        const isStream = options?.responseType == "arraybuffer" || options?.responseType == "blob" || options?.responseType == "stream";
        if (options?.downloadProgressCallback && isStream) {
            const declaredLength = Number(response.headers.get('Content-Length') ?? options?.contentLength)
            const contentLength = Number.isFinite(declaredLength) ? declaredLength : 0
            let receivedLength = 0;
            const chunks: Uint8Array[] = [];
            const reader = response.body?.getReader()
            if (!reader) {
                throw new Error('Incomplete download')
            }
            const signal = this.abortControllerMap.get(url)?.signal
            const cancelReader = () => {
                void reader.cancel().catch(() => undefined)
            }
            signal?.addEventListener('abort', cancelReader)
            let finished = false
            try {
                while (true) {
                    if (signal?.aborted) {
                        throw createAbortError()
                    }
                    const { done, value } = await reader.read()
                    if (done) {
                        finished = true
                        break
                    }
                    if (!value) {
                        continue
                    }
                    chunks.push(value)
                    receivedLength += value.byteLength
                    this.webContents.send("downloadProgress", { url, contentLength, receivedLength, done: contentLength > 0 && receivedLength >= contentLength })
                }
            } finally {
                signal?.removeEventListener('abort', cancelReader)
                this.abortControllerMap.delete(url)
            }
            if (signal?.aborted) {
                throw createAbortError()
            }
            if (!finished || (contentLength > 0 && receivedLength < contentLength)) {
                throw new Error('Incomplete download')
            }
            let chunksAll = new Uint8Array(receivedLength);
            let position = 0;
            for (const chunk of chunks) {
                chunksAll.set(chunk, position);
                position += chunk.byteLength;
            }
            if (options?.responseType == "arraybuffer") {
                return chunksAll.buffer;
            }
            else if (options?.responseType == "blob" || options?.responseType == "stream") {
                return new Blob([chunksAll])
            }
            return chunksAll.buffer;
        }
        try {
            return await this.response(response, options.responseType);
        } finally {
            this.abortControllerMap.delete(url)
        }
    }

    async response(response: Response, responseType: any) {
        if (responseType == "text") {
            return await response.text();
        }
        else if (!responseType || responseType == "json") {
            try {
                return await response.json();
            } catch (e) {
                return {};
            }
        } else if (responseType == "arraybuffer") {
            return await response.arrayBuffer();
        } else if (responseType == "blob") {
            return await response.blob();
        } else if (responseType == "stream") {
            return await response.blob();
        }
        return await response.text();
    }
    async post(url: string, data: any | FormData, options?: any): Promise<any> {
        //目前不支持文件传输
        // console.log('url', url, 'data', data, 'options', options)
        const config: RequestInit = {};
        if (options?.headers) {
            config.headers = options.headers;
        }
        config.method = "post"
        // config.mode="no-cors"
        if (options?.abortController) {
            const abortController = new AbortController();
            config.signal = abortController.signal;
            this.abortControllerMap.set(url, abortController)
        }
        config.body = postBody(data, options);
        if (sendsJson(data, options)) {
            config.headers = withJsonContentType(config.headers);
        }
        let res: Response
        try {
            res = await fetch(url, config);
        } catch (error) {
            this.abortControllerMap.delete(url)
            throw error
        }
        try {
            if (!res.ok) {
                await throwIfHttpFailed(res)
            }
            return await this.response(res, options?.responseType);
        } finally {
            this.abortControllerMap.delete(url)
        }
    }

    async getRange(url: string, range: { start: number; end: number }, options?: any) {
        if (!Number.isInteger(range?.start) || !Number.isInteger(range?.end) || range.start < 0 || range.end < range.start) {
            throw new RangeError(`Invalid byte range: ${range?.start}-${range?.end}`)
        }
        const rangeHeader = `bytes=${range.start}-${range.end - 1}`
        const seen = new Set<string>()
        let current = url
        let previous = url
        if (options?.abortController) {
            this.abortControllerMap.set(url, new AbortController())
        }
        try {
            for (let followed = 0; ; followed += 1) {
                seen.add(current)
                const response = await fetch(current, {
                    method: 'GET',
                    headers: headersForRedirectHop(options?.headers, previous, current, rangeHeader),
                    redirect: 'manual',
                    signal: this.abortControllerMap.get(url)?.signal,
                })
                const next = redirectTarget(response.status, headerRecord(response.headers), current)
                if (next && !seen.has(next) && followed < MAX_REDIRECTS) {
                    await response.body?.cancel().catch(() => undefined)
                    previous = current
                    current = next
                    continue
                }
                if (!response.ok && response.status !== 206) {
                    await throwIfHttpFailed(response)
                }
                const contentRange = parseContentRange(response.headers.get('Content-Range'))
                const partial = response.status === 206
                const declaredLength = Number(response.headers.get('Content-Length'))
                const storedLength = Number(options?.contentLength)
                const fileTotal = Number.isFinite(storedLength) && storedLength > 0
                    ? storedLength
                    : partial
                        ? (contentRange?.totalSize ?? 0)
                        : (Number.isFinite(declaredLength) ? declaredLength : 0)
                const data = options?.downloadProgressCallback
                    ? await this.readRangeBody(url, response, range.start, partial, fileTotal)
                    : new Uint8Array(await response.arrayBuffer())
                return {
                    data,
                    status: response.status,
                    totalSize: partial ? contentRange?.totalSize : undefined,
                    partial,
                }
            }
        } finally {
            this.abortControllerMap.delete(url)
        }
    }

    private async readRangeBody(
        url: string,
        response: Response,
        rangeStart: number,
        partial: boolean,
        fileTotal: number,
    ) {
        const reader = response.body?.getReader()
        if (!reader) {
            return new Uint8Array(await response.arrayBuffer())
        }
        const base = partial ? rangeStart : 0
        const signal = this.abortControllerMap.get(url)?.signal
        const chunks: Uint8Array[] = []
        let received = 0
        const cancelReader = () => {
            void reader.cancel().catch(() => undefined)
        }
        signal?.addEventListener('abort', cancelReader)
        try {
            while (true) {
                if (signal?.aborted) {
                    throw createAbortError()
                }
                const { done, value } = await reader.read()
                if (done) {
                    break
                }
                if (!value?.byteLength) {
                    continue
                }
                chunks.push(value)
                received += value.byteLength
                this.webContents.send('downloadProgress', {
                    url,
                    contentLength: fileTotal,
                    receivedLength: base + received,
                    done: false,
                })
            }
        } finally {
            signal?.removeEventListener('abort', cancelReader)
        }
        if (signal?.aborted) {
            throw createAbortError()
        }
        const data = new Uint8Array(received)
        let position = 0
        for (const chunk of chunks) {
            data.set(chunk, position)
            position += chunk.byteLength
        }
        return data
    }

    async getConfig<T>(urls: string[], defaultValue: T, responseType?: any): Promise<any> {
        if (!urls || urls.length == 0)
            return {};
        if (!responseType) {
            responseType = "json"
        }
        const datas: T[] = [];
        const promises: Promise<any>[] = [];
        for (let i = 0; i < urls.length; i++) {
            const url = urls[i];
            try {
                const p = this.get(url, { responseType: responseType });
                promises.push(p);
                // let data = await this.runtime.httpClient.get(url,{responseType:responseType});                
                // datas.push(data as T);
            } catch (err) {
                console.log(err);
            }
        }

        for (let i = 0; i < promises.length; i++) {
            try {
                const data = await promises[i];
                if (data && data != "") {
                    datas.push(data);
                }
            } catch (err) {
                console.log(err);
            }
        }
        if (datas.length == 0)
            return {};
        if (!defaultValue) {
            const options = Object.assign({}, ...datas);
            return options;
        }
        else {
            const options = Object.assign(defaultValue as any, ...datas);
            return options;
        }
    }

}

const headerRecord = (headers: Headers) => {
    const record: Record<string, string> = {}
    headers.forEach((value, key) => {
        record[key] = value
    })
    return record
}

const headerValue = (headers: any, name: string) => {
    if (!headers) {
        return ''
    }
    if (typeof headers.get === 'function') {
        return String(headers.get(name) ?? '')
    }
    for (const [key, value] of Object.entries(headers)) {
        if (key.toLowerCase() === name) {
            return String(value ?? '')
        }
    }
    return ''
}

const sendsJson = (data: any, options?: any) => {
    if (typeof FormData !== 'undefined' && data instanceof FormData) {
        return false
    }
    if (options?.requestBodyType === 'raw') {
        return true
    }
    return headerValue(options?.headers, 'content-type').toLowerCase().includes('application/json')
}

const postBody = (data: any, options?: any) => {
    if (typeof FormData !== 'undefined' && data instanceof FormData) {
        return data
    }
    if (sendsJson(data, options)) {
        return typeof data === 'string' ? data : JSON.stringify(data ?? {})
    }
    if (data && typeof data === 'object') {
        const formData = new FormData();
        const keys = Object.keys(data);
        for (let i = 0; i < keys.length; i++) {
            formData.append(keys[i], data[keys[i]]);//不能编码
        }
        return formData
    }
    return data
}

const withJsonContentType = (headers: any) => {
    if (headers && typeof headers.get === 'function' && typeof headers.set === 'function') {
        if (!headerValue(headers, 'content-type')) {
            headers.set('Content-Type', 'application/json')
        }
        return headers
    }
    const next = headers && typeof headers === 'object' ? { ...headers } : {}
    if (!headerValue(next, 'content-type')) {
        next['Content-Type'] = 'application/json'
    }
    return next
}

const throwIfHttpFailed = async (response: Response): Promise<never> => {
    const text = await response.text().catch(() => '')
    const suffix = text ? `,message: ${text}` : ''
    if (response.status == 404) {
        throw new Error(`File not found! status: ${response.status}${suffix}`)
    }
    if (response.status == 403) {
        throw new Error(`Forbidden! status: ${response.status}${suffix}`)
    }
    if (response.status == 401) {
        throw new Error(`Unauthorized! status: ${response.status}${suffix}`)
    }
    throw new Error(`HTTP error! status: ${response.status}${suffix}`)
}