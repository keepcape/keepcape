import { createSelectionCitation, type AiDraft } from '@/ai/chat'
import { prepareChatImageFromBlob, type ChatImagePorts } from '@/ai/chat/prepareChatImages'
import type { IFileVisitor } from '@/fileVisitor'
import { composeImageAskContext } from '@/image/askAi/imageAskContext'
import type { Mark } from '@/services/mark/Mark'

export type MarkAskAiDraftPorts = {
  fileVisitor?: Pick<IFileVisitor, 'readFile'>
  globalWorker?: ChatImagePorts
}

type AskAiMark = Pick<
  Mark,
  | 'simpleId'
  | 'text'
  | 'url'
  | 'navTitle'
  | 'navUrl'
  | 'pageNumber'
  | 'filePath'
  | 'thumbnail'
  | 'imageUrl'
  | 'contentRange'
  | 'pdfDest'
>

const dataUrl = (value: string | undefined) => {
  const text = value?.trim() ?? ''
  return text.startsWith('data:') ? text : undefined
}

const readCollectedBlob = async (ports: MarkAskAiDraftPorts | undefined, filePath: string) => {
  if (!ports?.fileVisitor) {
    return undefined
  }
  try {
    return await ports.fileVisitor.readFile(filePath)
  } catch {
    return undefined
  }
}

const preparedImage = async (ports: MarkAskAiDraftPorts | undefined, blob: Blob) => {
  if (!ports?.globalWorker) {
    return undefined
  }
  try {
    return (await prepareChatImageFromBlob(ports.globalWorker, blob, 'image')).dataUrl
  } catch {
    return undefined
  }
}

/** Highlight text becomes a visible citation. A collected image becomes an attachment plus its location. Notes stay out. */
export const createMarkAskAiDraft = async (
  ports: MarkAskAiDraftPorts | undefined,
  mark: AskAiMark,
  resourceTitle: string,
): Promise<AiDraft | undefined> => {
  const text = mark.text.trim()
  const filePath = mark.filePath?.trim()
  const preview = dataUrl(mark.thumbnail) ?? dataUrl(mark.imageUrl)
  let image: string | undefined
  if (filePath) {
    const blob = await readCollectedBlob(ports, filePath)
    if (blob) {
      image = await preparedImage(ports, blob)
    }
  }
  if (!image) {
    image = preview
  }
  if (image) {
    const imageContext = composeImageAskContext({ alt: text })
    return {
      images: [image],
      ...(imageContext ? { imageContext } : {}),
    }
  }
  if (!text) {
    return undefined
  }
  const citation = createSelectionCitation({
    simpleId: mark.simpleId,
    resourceTitle,
    url: mark.url,
    navPointTitle: mark.navTitle,
    navUrl: mark.navUrl,
    selectedText: text,
    pageNumber: mark.pageNumber,
  })
  if (!citation) {
    return undefined
  }
  return { citation }
}
