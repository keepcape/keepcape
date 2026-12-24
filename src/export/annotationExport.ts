import type { IDevice, Reader } from '@foxycape/core/kernal'
import { notifyDownloadStarted, notifySavedDocument } from '@/notifier/fileSaveNotice'
import type { IClipboard, IFileVisitor } from '@/fileVisitor'
import { downloadBlob } from '@/image/dom'
import type { ISaveImage } from '@/image/ISaveImage'
import { shareOrCopyCard } from '@/services/share/card/exportShareCard'
import type { IAppWindow } from '@/window/IAppWindow'
import {
  buildAnnotationFileName,
  buildAnnotationMarkdown,
  buildAnnotationPlainText,
  type AnnotationExportItem,
  type AnnotationExportKind,
  type AnnotationMarkdownCopy,
  type AnnotationMarkdownOptions,
} from './annotationMarkdown'

const SHARE_IMAGE_NAME = 'keepcape.png'

export type AnnotationExportPorts = {
  device?: Pick<IDevice, 'getHostType' | 'getDeviceType'>
  appWindow?: IAppWindow
  fileVisitor?: IFileVisitor
  clipboard?: IClipboard
  saveImage?: ISaveImage
}

const markdownBlob = (markdown: string) =>
  new Blob([markdown], { type: 'text/markdown;charset=utf-8' })

const savedDisplayPath = (saved: string) => {
  const prefix = /^file:\/\//i.exec(saved)
  if (!prefix) {
    return saved
  }
  const path = saved.slice(prefix[0].length)
  try {
    return decodeURIComponent(path)
  } catch {
    return path
  }
}

export const isMobileNativeHost = (ports?: AnnotationExportPorts) => {
  if (!ports?.device) {
    return false
  }
  return ports.device.getHostType() === 'native' && !ports.appWindow
}

/** File export stays on desktop and the web app. Native phone and pad hide it. */
export const canExportMarkdownFile = (ports?: AnnotationExportPorts) => {
  if (!ports?.device) {
    return true
  }
  if (ports.device.getHostType() === 'web') {
    return true
  }
  return ports.device.getDeviceType() === 'desktop'
}

const shareWasCancelled = (error: unknown) => {
  if (error instanceof DOMException && error.name === 'AbortError') {
    return true
  }
  const message = error instanceof Error ? error.message : ''
  return /cancel|abort/i.test(message)
}

const readNavPoints = async (reader: Reader | null | undefined) => {
  const nav = await reader?.getFileParser()?.getNav()
  return nav?.navPoints ?? []
}

export const renderAnnotationMarkdown = async (input: {
  reader: Reader | null | undefined
  items: AnnotationExportItem[]
  options: AnnotationMarkdownOptions
  copy: AnnotationMarkdownCopy
}) => buildAnnotationMarkdown(input.items, await readNavPoints(input.reader), input.options, input.copy)

export const renderAnnotationPlainText = async (input: {
  reader: Reader | null | undefined
  items: AnnotationExportItem[]
  options: AnnotationMarkdownOptions
  copy: AnnotationMarkdownCopy
}) => buildAnnotationPlainText(input.items, await readNavPoints(input.reader), input.options, input.copy)

export const shareAnnotationImage = async (ports: AnnotationExportPorts | undefined, blob: Blob) => {
  const visitor = ports?.fileVisitor
  if (visitor) {
    if (isMobileNativeHost(ports) || visitor.prepareShare) {
      try {
        await visitor.prepareShare?.(blob, SHARE_IMAGE_NAME)
      } catch {
        // The share sheet can still open this image from memory.
      }
      try {
        await visitor.share(blob, SHARE_IMAGE_NAME)
        return 'shared' as const
      } catch (error) {
        if (shareWasCancelled(error)) {
          return 'cancelled' as const
        }
        throw error
      }
    }
  }
  return shareOrCopyCard(ports?.clipboard, blob)
}

export const saveAnnotationImage = async (ports: AnnotationExportPorts | undefined, blob: Blob) => {
  if (!ports?.saveImage) {
    return false
  }
  return ports.saveImage.saveExportedImage(SHARE_IMAGE_NAME, blob)
}

export const saveAnnotationMarkdown = async (
  ports: AnnotationExportPorts | undefined,
  input: {
    reader: Reader | null | undefined
    kind: AnnotationExportKind
    title: string
    items: AnnotationExportItem[]
    options: AnnotationMarkdownOptions
    copy: AnnotationMarkdownCopy
  },
) => {
  const markdown = await renderAnnotationMarkdown(input)
  const fileName = buildAnnotationFileName(input.title, input.kind)
  const blob = markdownBlob(markdown)
  if (!ports?.device || ports.device.getHostType() === 'web') {
    await downloadBlob(fileName, blob)
    notifyDownloadStarted()
    return
  }
  const saved = await ports.fileVisitor?.saveFile(blob, fileName, {
    externalStorage: true,
    chooseLocation: true,
  })
  if (!saved) {
    return
  }
  notifySavedDocument(saved, savedDisplayPath(saved), { view: false })
}
