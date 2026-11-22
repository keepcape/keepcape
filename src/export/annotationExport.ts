import type { Reader } from '@foxycape/core/kernal'
import { getHostContext, hasHostContext } from '@/hostContext'
import { getAppNotifier } from '@/notifier/getAppNotifier'
import type { NoticeOptions } from '@/notifier/DomNotifier'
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

export const isMobileNativeHost = () => {
  if (!hasHostContext()) {
    return false
  }
  const host = getHostContext()
  return host.device.getHostType() === 'native' && !host.appWindow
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

export const saveAnnotationImage = async (blob: Blob) => {
  await saveExportedImage(SHARE_IMAGE_NAME, blob)
}

export const saveAnnotationMarkdown = async (input: {
  reader: Reader | null | undefined
  kind: AnnotationExportKind
  title: string
  items: AnnotationExportItem[]
  options: AnnotationMarkdownOptions
  copy: AnnotationMarkdownCopy
  exportedMessage: string
  viewLabel: string
}) => {
  const markdown = await renderAnnotationMarkdown(input)
  const fileName = buildAnnotationFileName(input.title, input.kind)
  const blob = markdownBlob(markdown)
  if (!hasHostContext()) {
    return
  }
  const visitor = getHostContext().fileVisitor
  const saved = await visitor.saveFile(blob, fileName, { externalStorage: true })
  if (!saved || !visitor.showFile) {
    return
  }
  const showFile = visitor.showFile
  const notice: NoticeOptions = {
    placement: 'bottom',
    duration: 8000,
    action: {
      label: input.viewLabel,
      onClick: () => {
        void showFile(saved)
      },
    },
  }
  getAppNotifier().success(input.exportedMessage, notice)
}
