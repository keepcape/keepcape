export const IMAGE_ASK_CONTEXT_MAX_CHARS = 1000
export const PDF_ASK_CONTEXT_PADDING = 80

export const composeImageAskContext = (input: {
  nearbyText?: string
  alt?: string
  caption?: string
}) => {
  const nearby = input.nearbyText?.trim() ?? ''
  const alt = input.alt?.trim() ?? ''
  const caption = input.caption?.trim() ?? ''
  const parts: string[] = []
  if (alt && !nearby.includes(alt)) {
    parts.push(alt)
  }
  if (caption && caption !== alt && !nearby.includes(caption)) {
    parts.push(caption)
  }
  if (nearby) {
    parts.push(nearby)
  }
  const text = parts.join('\n').trim()
  if (text.length <= IMAGE_ASK_CONTEXT_MAX_CHARS) {
    return text
  }
  return text.slice(0, IMAGE_ASK_CONTEXT_MAX_CHARS)
}

export type PdfAskTextFragment = {
  text: string
  x: number
  y: number
  height: number
}

export const mapPdfTextItem = (viewport: readonly number[], item: readonly number[]) => {
  const c = viewport[0] * item[2] + viewport[2] * item[3]
  const d = viewport[1] * item[2] + viewport[3] * item[3]
  const x = viewport[0] * item[4] + viewport[2] * item[5] + viewport[4]
  const y = viewport[1] * item[4] + viewport[3] * item[5] + viewport[5]
  return { x, y, height: Math.hypot(c, d) || 0 }
}

export const collectNearbyPdfText = (
  fragments: PdfAskTextFragment[],
  image: { y: number; height: number },
  padding = PDF_ASK_CONTEXT_PADDING,
) => {
  const top = image.y - padding
  const bottom = image.y + image.height + padding
  const nearby = fragments
    .filter((item) => {
      const text = item.text.trim()
      if (!text) {
        return false
      }
      const itemBottom = item.y + item.height
      return itemBottom >= top && item.y <= bottom
    })
    .sort((left, right) => left.y - right.y || left.x - right.x)
  return composeImageAskContext({
    nearbyText: nearby.map((item) => item.text.trim()).join(' '),
  })
}
