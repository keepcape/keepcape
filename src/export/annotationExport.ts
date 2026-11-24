import type { Reader } from '@foxycape/core/kernal'
import { notifyDownloadStarted, notifySavedDocument } from '@/fileVisitor'
import { getHostContext, hasHostContext } from '@/hostContext'
import { downloadBlob } from '@/image/dom'
import { saveExportedImage } from '@/image/saveImage'
import { shareOrCopyCard } from '@/services/share/card/exportShareCard'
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

export const isMobileNativeHost = () => {
  if (!hasHostContext()) {
    return false
  }
  const host = getHostContext()
  return host.device.getHostType() === 'native' && !host.appWindow
}

/** File export stays on desktop and the web app. Native phone and pad hide it. */
export const canExportMarkdownFile = () => {
  if (!hasHostContext()) {
    return true
  }
  const device = getHostContext().device
  if (device.getHostType() === 'web') {
    return true
  }
  return device.getDeviceType() === 'desktop'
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

export const shareAnnotationImage = async (blob: Blob) => {
  if (hasHostContext()) {
    const visitor = getHostContext().fileVisitor
    if (isMobileNativeHost() || visitor.prepareShare) {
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
  return shareOrCopyCard(blob)
}

export const saveAnnotationImage = async (blob: Blob) => saveExportedImage(SHARE_IMAGE_NAME, blob)

export const saveAnnotationMarkdown = async (input: {
  reader: Reader | null | undefined
  kind: AnnotationExportKind
  title: string
  items: AnnotationExportItem[]
  options: AnnotationMarkdownOptions
  copy: AnnotationMarkdownCopy
}) => {
  const markdown = await renderAnnotationMarkdown(input)
  const fileName = buildAnnotationFileName(input.title, input.kind)
  const blob = markdownBlob(markdown)
  if (!hasHostContext() || getHostContext().device.getHostType() === 'web') {
    await downloadBlob(fileName, blob)
    notifyDownloadStarted()
    return
  }
  const saved = await getHostContext().fileVisitor.saveFile(blob, fileName, {
    externalStorage: true,
    chooseLocation: true,
  })
  if (!saved) {
    return
  }
  notifySavedDocument(saved, savedDisplayPath(saved), { view: false })
}
