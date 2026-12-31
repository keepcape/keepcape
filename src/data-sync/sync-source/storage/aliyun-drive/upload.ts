import { asBody, readUploadChunks, sendWithServerRetry } from '../upload-stream'
import { failAliyunDrive, type AliyunDriveClient } from './client'

const mebibyte = 1024 * 1024
const defaultPartSize = 20 * mebibyte
const maxPartCount = 10000

export type AliyunDrivePart = {
  partNumber: number
  uploadUrl: string
}

const asRecord = (body: unknown) => (body && typeof body === 'object' ? (body as Record<string, unknown>) : undefined)

export const aliyunDrivePartSize = (size: number) => {
  let partSize = defaultPartSize
  while (size > 0 && Math.ceil(size / partSize) > maxPartCount) {
    partSize *= 2
  }
  return partSize
}

const partCount = (size: number, partSize: number) => (size === 0 ? 1 : Math.ceil(size / partSize))

const readParts = (body: unknown): AliyunDrivePart[] => {
  const list = asRecord(body)?.part_info_list
  if (!Array.isArray(list)) {
    return []
  }
  return list.flatMap((item) => {
    const record = asRecord(item)
    const uploadUrl = typeof record?.upload_url === 'string' ? record.upload_url : ''
    const partNumber = Number(record?.part_number)
    if (!uploadUrl || !Number.isInteger(partNumber) || partNumber <= 0) {
      return []
    }
    return [{ partNumber, uploadUrl }]
  })
}

const putPart = async (client: AliyunDriveClient, uploadUrl: string, bytes: Uint8Array) => {
  const response = await sendWithServerRetry(() =>
    client.httpClient.fetch(uploadUrl, {
      method: 'PUT',
      body: asBody(bytes),
    }),
  )
  if (response.status !== 200 && response.status !== 409) {
    await response.body?.cancel()
    failAliyunDrive(response.status)
  }
  await response.body?.cancel()
}

/** Create the file, PUT each slice, then complete the upload. */
export const uploadAliyunDriveFile = async (
  client: AliyunDriveClient,
  parentId: string,
  name: string,
  body: ReadableStream<Uint8Array>,
  size: number,
) => {
  const partSize = aliyunDrivePartSize(size)
  const count = partCount(size, partSize)
  const created = await client.postJson('/adrive/v1.0/openFile/create', {
    drive_id: await client.driveId(),
    parent_file_id: parentId,
    name,
    type: 'file',
    size,
    check_name_mode: 'refuse',
    part_info_list: Array.from({ length: count }, (_, index) => ({ part_number: index + 1 })),
  })
  const fileId = asRecord(created)?.file_id
  const uploadId = asRecord(created)?.upload_id
  if (typeof fileId !== 'string' || !fileId) {
    throw new Error('Aliyun Drive upload returned no file id')
  }
  if (asRecord(created)?.rapid_upload === true || asRecord(created)?.exist === true) {
    for await (const _chunk of readUploadChunks(body, size, partSize)) {
      // Rapid upload still has to consume the caller stream.
    }
    return
  }
  if (typeof uploadId !== 'string' || !uploadId) {
    throw new Error('Aliyun Drive upload returned no upload id')
  }
  let parts = readParts(created)
  if (parts.length < count) {
    const refreshed = await client.postJson('/adrive/v1.0/openFile/getUploadUrl', {
      drive_id: await client.driveId(),
      file_id: fileId,
      upload_id: uploadId,
      part_info_list: Array.from({ length: count }, (_, index) => ({ part_number: index + 1 })),
    })
    parts = readParts(refreshed)
  }
  if (parts.length < count) {
    throw new Error('Aliyun Drive upload url is missing')
  }
  const partsByNumber = new Map(parts.map((part) => [part.partNumber, part.uploadUrl]))
  if (size === 0) {
    for await (const _chunk of readUploadChunks(body, 0, partSize)) {
      // Drain the empty stream so length checks still run.
    }
    const uploadUrl = partsByNumber.get(1)
    if (!uploadUrl) {
      throw new Error('Aliyun Drive upload url is missing')
    }
    await putPart(client, uploadUrl, new Uint8Array())
  } else {
    let partNumber = 1
    for await (const chunk of readUploadChunks(body, size, partSize)) {
      const uploadUrl = partsByNumber.get(partNumber)
      if (!uploadUrl) {
        throw new Error('Aliyun Drive upload url is missing')
      }
      await putPart(client, uploadUrl, chunk)
      partNumber += 1
    }
  }
  await client.postJson('/adrive/v1.0/openFile/complete', {
    drive_id: await client.driveId(),
    file_id: fileId,
    upload_id: uploadId,
  })
}
