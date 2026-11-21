export type AnnotationCopyMode = 'markdown' | 'plain'

const MARKDOWN_DATA_IMAGE = /!\[[^\]]*]\(data:image[^)]*\)/gi
const HTML_DATA_IMAGE = /<img\b[^>]*\bsrc="data:image[^"]*"[^>]*>/gi

/** Drop embedded data-URL images so a smaller text payload can still be copied. */
export const stripAnnotationImages = (text: string) =>
  text
    .replace(MARKDOWN_DATA_IMAGE, '')
    .replace(HTML_DATA_IMAGE, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

/**
 * Plain copy of an image-only item is empty. Use the markdown, which carries the picture.
 */
export const annotationCopyPayload = (input: {
  mode: AnnotationCopyMode
  plain: string
  markdown: string
}) => {
  const chosen = (input.mode === 'markdown' ? input.markdown : input.plain).trim()
  if (chosen) {
    return chosen
  }
  return input.markdown.trim()
}

/** Text left after removing images. Empty when the clipboard payload was only a picture. */
export const annotationCopyFallback = (text: string) => {
  if (!/data:image/i.test(text)) {
    return ''
  }
  const stripped = stripAnnotationImages(text)
  if (!stripped || stripped === text.trim()) {
    return ''
  }
  return stripped
}

export const copyAnnotationText = async (
  text: string,
  write: (value: string) => Promise<boolean>,
) => {
  const primary = text.trim()
  if (!primary) {
    return false
  }
  try {
    if (await write(primary)) {
      return true
    }
  } catch {
    // The picture may be too large for the clipboard. Try the text alone.
  }
  const fallback = annotationCopyFallback(primary)
  if (!fallback) {
    return false
  }
  try {
    return await write(fallback)
  } catch {
    return false
  }
}
