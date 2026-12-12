import { createImageCitation, createSelectionCitation, type AiDraft } from '@/ai/chat'
import { prepareChatImageFromBlob } from '@/ai/chat/prepareChatImages'
import { getHostContext, hasHostContext } from '@/hostContext'
import { composeImageAskContext } from '@/image/askAi/imageAskContext'
import type { Mark } from '@/services/mark/Mark'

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

const readCollectedBlob = async (filePath: string) => {
  if (!hasHostContext()) {
    return undefined
  }
  try {
    return await getHostContext().fileVisitor.readFile(filePath)
  } catch {
    return undefined
  }
}

const preparedImage = async (blob: Blob) => {
  try {
    return (await prepareChatImageFromBlob(blob, 'image')).dataUrl
  } catch {
    return undefined
  }
}

/** Highlight text becomes a visible citation. A collected image becomes an attachment plus its location. Notes stay out. */
export const createMarkAskAiDraft = async (
  mark: AskAiMark,
  resourceTitle: string,
): Promise<AiDraft | undefined> => {
  const text = mark.text.trim()
  const filePath = mark.filePath?.trim()
  const preview = dataUrl(mark.thumbnail) ?? dataUrl(mark.imageUrl)
  let image: string | undefined
  if (filePath) {
    const blob = await readCollectedBlob(filePath)
    if (blob) {
      image = await preparedImage(blob)
    }
  }
  if (!image) {
    image = preview
  }
  if (image) {
    const imageContext = composeImageAskContext({ alt: text })
    const reflowable = mark.contentRange.kind === 'reflowable' ? mark.contentRange : undefined
    const fixedPage = mark.contentRange.kind === 'fixed'
      ? mark.contentRange.geometries[0]?.pageNumber
      : undefined
    const citation = createImageCitation({
      simpleId: mark.simpleId,
      resourceTitle,
      url: mark.url,
      pageNumber: mark.pageNumber ?? fixedPage,
      tagName: reflowable?.start.tagName,
      tagIndex: reflowable?.start.tagIndex,
      pdfDest: mark.pdfDest,
      navPointTitle: mark.navTitle,
      navUrl: mark.navUrl,
    })
    return {
      images: [image],
      ...(imageContext ? { imageContext } : {}),
      ...(citation ? { citation } : {}),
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
