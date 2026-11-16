export type AnnotationIconName =
  | 'highlighter'
  | 'wavy'
  | 'underline'
  | 'bookmark'
  | 'favorite'
  | 'note'
  | 'translate'
  | 'explain'
  | 'lookup'

const ICON_PATHS: Record<AnnotationIconName, string> = {
  highlighter:
    '<path d="m9 11-6 6v3h3l6-6"/><path d="m15 5 4 4"/><path d="M13.5 6.5 17.5 10.5"/><path d="m16 3 5 5-9.5 9.5a2.1 2.1 0 0 1-3 0L5 14a2.1 2.1 0 0 1 0-3Z"/>',
  wavy: '<path d="M3 17c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2"/><path d="M4 7h16"/><path d="M6 3v4"/><path d="M18 3v4"/>',
  underline: '<path d="M6 4v6a6 6 0 0 0 12 0V4"/><path d="M4 20h16"/>',
  bookmark: '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>',
  favorite:
    '<rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
  note: '<path d="M12 20h9"/><path d="M16.376 3.622a1 1 0 0 1 3.002 3.002L7.368 18.635a2 2 0 0 1-.855.506l-2.872.838a.5.5 0 0 1-.62-.62l.838-2.872a2 2 0 0 1 .506-.854z"/>',
  translate: '<path d="m5 8 6 6"/><path d="m4 14 6-6 2-3"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="m22 22-5-10-5 10"/><path d="M14 18h6"/>',
  explain:
    '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/>',
  lookup: '<path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>',
}

const safeColor = (color: string) => {
  const value = color.trim()
  if (/^#[0-9a-fA-F]{3,8}$/.test(value)) {
    return value
  }
  if (/^rgba?\([^)]+\)$/.test(value)) {
    return value
  }
  if (/^[a-zA-Z]+$/.test(value)) {
    return value
  }
  return '#666666'
}

const svgText = (name: AnnotationIconName, color: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON_PATHS[name]}</svg>`

const toBase64 = (text: string) => {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }
  return btoa(binary)
}

export const buildAnnotationIconMarkdown = (name: AnnotationIconName, color: string) => {
  const svg = svgText(name, safeColor(color))
  const imageData = `data:image/svg+xml;base64,${toBase64(svg)}`
  return `<img src="${imageData}" width="14" height="14" style="width:14px;height:14px;vertical-align:baseline;" />`
}
