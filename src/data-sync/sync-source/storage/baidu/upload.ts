import { md5 } from 'hash-wasm'
import { readUploadChunks, sendWithServerRetry } from '../upload-stream'
import { baiduHeaders, failBaidu, readBaiduErrno, type BaiduClient } from './client'

const mebibyte = 1024 * 1024

/** Ordinary Baidu users upload in 4 MiB slices. */
export const baiduChunkSize = 4 * mebibyte

const locateUploadUrl = 'https://d.pcs.baidu.com/rest/2.0/pcs/file'

const asRecord = (body: unknown) => (body && typeof body === 'object' ? (body as Record<string, unknown>) : undefined)

const readHttpsServer = (body: unknown) => {
  const servers = asRecord(body)?.servers
  if (!Array.isArray(servers)) {
    return undefined
  }
  for (const item of servers) {
    const server = asRecord(item)?.server
    if (typeof server !== 'string' || !server.trim()) {
      continue
    }
    const url = server.startsWith('http') ? server : `https://${server}`
    if (url.startsWith('https://')) {
      return url.replace(/\/+$/, '')
    }
  }
  return undefined
}

const readNeededParts = (body: unknown, total: number) => {
  const blockList = asRecord(body)?.block_list
  if (!Array.isArray(blockList) || blockList.length === 0) {
    return total > 0 ? [0] : [0]
  }
  return blockList.map((item) => Number(item)).filter((item) => Number.isInteger(item) && item >= 0)
}

const collectChunks = async (body: ReadableStream<Uint8Array>, size: number) => {
  const chunks: Uint8Array[] = []
  if (size === 0) {
    for await (const _chunk of readUploadChunks(body, 0, baiduChunkSize)) {
      // Drain the empty stream so length checks still run.
    }
    chunks.push(new Uint8Array())
    return chunks
  }
  for await (const chunk of readUploadChunks(body, size, baiduChunkSize)) {
    chunks.push(chunk)
  }
  return chunks
}

const locateUploadHost = async (client: BaiduClient, path: string, uploadId: string) => {
  const url = new URL(locateUploadUrl)
  url.searchParams.set('method', 'locateupload')
  url.searchParams.set('appid', '250528')
  url.searchParams.set('path', path)
  url.searchParams.set('uploadid', uploadId)
  url.searchParams.set('upload_version', '2.0')
  const body = await client.fetchJson(url.toString())
  const errno = readBaiduErrno(body)
  if (errno !== 0 && errno !== -1) {
    failBaidu(errno)
  }
  const host = readHttpsServer(body)
  if (!host) {
    throw new Error('Baidu Netdisk upload host is missing')
  }
  return host
}

const uploadPart = async (client: BaiduClient, host: string, path: string, uploadId: string, partseq: number, bytes: Uint8Array) => {
  const url = new URL(`${host}/rest/2.0/pcs/superfile2`)
  url.searchParams.set('method', 'upload')
  url.searchParams.set('type', 'tmpfile')
  url.searchParams.set('path', path)
  url.searchParams.set('uploadid', uploadId)
  url.searchParams.set('partseq', String(partseq))
  const form = new FormData()
  form.append('file', new Blob([Uint8Array.from(bytes)]), 'chunk')
  const response = await sendWithServerRetry(() =>
    client.httpClient.fetch(url.toString(), {
      method: 'POST',
      headers: baiduHeaders(),
      body: form,
    }),
  )
  const text = await response.text()
  if (!response.ok) {
    throw new Error(`Baidu Netdisk request failed: ${response.status}`)
  }
  const body = text.trim() ? (JSON.parse(text) as unknown) : undefined
  const errno = readBaiduErrno(body)
  if (errno !== 0 && errno !== -1) {
    failBaidu(errno)
  }
  const uploadedMd5 = asRecord(body)?.md5
  return typeof uploadedMd5 === 'string' && uploadedMd5 ? uploadedMd5 : undefined
}

/** Precreate, upload slices, then create the file. Overwrites a same-name file. */
export const uploadBaiduFile = async (
  client: BaiduClient,
  path: string,
  body: ReadableStream<Uint8Array>,
  size: number,
) => {
  const chunks = await collectChunks(body, size)
  const blockList = await Promise.all(chunks.map((chunk) => md5(chunk)))
  const created = await client.postForm('precreate', {
    path,
    size: String(size),
    isdir: '0',
    autoinit: '1',
    rtype: '3',
    block_list: JSON.stringify(blockList),
  })
  const precreateErrno = readBaiduErrno(created)
  if (precreateErrno !== 0) {
    failBaidu(precreateErrno)
  }
  if (Number(asRecord(created)?.return_type) === 2) {
    return
  }
  const uploadId = asRecord(created)?.uploadid
  if (typeof uploadId !== 'string' || !uploadId) {
    throw new Error('Baidu Netdisk upload session returned no id')
  }
  const host = await locateUploadHost(client, path, uploadId)
  const uploaded = [...blockList]
  for (const partseq of readNeededParts(created, chunks.length)) {
    const chunk = chunks[partseq]
    if (!chunk) {
      throw new Error('Baidu Netdisk upload slice is missing')
    }
    uploaded[partseq] = (await uploadPart(client, host, path, uploadId, partseq, chunk)) ?? blockList[partseq]
  }
  const finished = await client.postForm('create', {
    path,
    size: String(size),
    isdir: '0',
    rtype: '3',
    uploadid: uploadId,
    block_list: JSON.stringify(uploaded),
  })
  const createErrno = readBaiduErrno(finished)
  if (createErrno !== 0) {
    failBaidu(createErrno)
  }
}
