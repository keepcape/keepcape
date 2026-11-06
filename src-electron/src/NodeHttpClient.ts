import { WebContents } from "electron";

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
        if (options.headers) {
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
        if (options.headers) {
            config.headers = options.headers;
        }
        config.method = "post"
        // config.mode="no-cors"
        config.signal = options?.abortController?.signal;
        const formData = new FormData();
        const keys = Object.keys(data);
        for (let i = 0; i < keys.length; i++) {
            formData.append(keys[i], data[keys[i]]);//不能编码
        }
        config.body = formData;
        const res = await fetch(url, config);
        return await this.response(res, options.responseType);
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