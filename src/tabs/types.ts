import type { ResourceTabPayload } from '@/reader-api/resourceTabPayload'

export type { ResourceTabPayload }

export type TabContentType = 'resource' | (string & {})

export type TabCover = string | ArrayBuffer

export type TabContent = {
    id: string
    type: TabContentType
    title?: string
    /** tab 封面，字符串为图片地址，ArrayBuffer 为封面二进制 */
    cover?: TabCover
    url?: unknown
    payload?: ResourceTabPayload
}

export type WorkspaceColumn = {
    id: string
    tabIds: string[]
    activeTabId: string | null
    widthRatio: number
}

export type OpenTabInput = {
    type?: TabContentType
    title?: string
    cover?: TabCover
    url?: unknown
    payload?: ResourceTabPayload
}

export const getTabUrlKey = (url: unknown) => {
    if (typeof url === 'string' && url.length > 0) {
        return url
    }
    if (typeof File !== 'undefined' && url instanceof File) {
        return `file:${url.name}:${url.size}:${url.lastModified}`
    }
    if (typeof FileSystemFileHandle !== 'undefined' && url instanceof FileSystemFileHandle) {
        return `handle:${url.name}`
    }
    return null
}
