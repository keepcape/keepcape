import { hash64Hex } from '@foxycape/core/kernal/common/xxh64'
import type { Font } from '@foxycape/core/kernal'
import { yieldToMain } from '@foxycape/core/kernal/web/scheduler'
import { reactive } from 'vue'
import { getHostContext, hasHostContext } from '@/hostContext'
import { loadFontPreviewText, saveFontPreviewText } from '@/mediaTypes/html/font/fontStorage'
import { fetchFontStylesheet } from './fontActivator'
import { formatFontFamily, unwrapFontFamily } from './fontFamily'

export const FONT_PREVIEW_DEFAULT = "Make clear what you don't understand."
const LEGACY_FONT_PREVIEW_TEXT = 'Hello, World.'
export const FONT_PREVIEW_MAX_LENGTH = 60
export const FONT_PREVIEW_DIR = 'fonts/preview'

const RTL_TEXT = /[\u0591-\u07FF\uFB1D-\uFDFD\uFE70-\uFEFC]/

export const fontPreviewState = reactive({
  text: FONT_PREVIEW_DEFAULT,
  families: {} as Record<string, string>,
  pending: {} as Record<string, true>,
})

type PreviewJob = {
  font: Font
  text: string
  session: number
  fontToken: number
}

type LocalFontReader = {
  readLocalFontBlob?: (name: string) => Promise<Blob | undefined>
  hasLocalFontBlob?: (name: string) => boolean
}

const visible = new Map<string, Font>()
const queue: PreviewJob[] = []
const faces = new Map<string, FontFace>()
const fontTokens = new Map<string, number>()
const styleIds = new Set<string>()
const styleByName = new Map<string, string>()

let committedText = ''
let ready = false
let usesLocaleDefault = true
let session = 0
let pumping = false
let activeJob: PreviewJob | undefined

export const clampFontPreviewText = (value: string) =>
  Array.from(value).slice(0, FONT_PREVIEW_MAX_LENGTH).join('')

export const normalizeFontPreviewText = (value: string) => {
  const clamped = clampFontPreviewText(value).trim()
  return clamped || FONT_PREVIEW_DEFAULT
}

export const fontPreviewTextKey = (text: string) => hash64Hex(normalizeFontPreviewText(text))

export const fontPreviewFileKey = (font: Pick<Font, 'name' | 'source'>) =>
  hash64Hex(`${font.source ?? ''}\0${font.name}`)

export const fontPreviewDirectory = (text: string) => `${FONT_PREVIEW_DIR}/${fontPreviewTextKey(text)}`

export const previewTextDirection = (text: string): 'ltr' | 'rtl' => (RTL_TEXT.test(text) ? 'rtl' : 'ltr')

export const rewritePreviewFontFamily = (css: string, family: string) =>
  css.replace(/font-family\s*:\s*(?:'[^']*'|"[^"]*"|[^;]+);/gi, `font-family: "${family}";`)

const previewFaceFamily = (font: Font) => `preview-${fontPreviewFileKey(font)}`

const styleIdFor = (font: Font) => `font-preview-${fontPreviewFileKey(font)}`

const localFontReader = (): LocalFontReader | undefined => {
  if (!hasHostContext()) {
    return undefined
  }
  return getHostContext().fontLoader as LocalFontReader
}

const hasLocalFontBlob = (name: string) => localFontReader()?.hasLocalFontBlob?.(name) === true

const needsQueuedLoad = (font: Font) => {
  if (font.source === 'google' || font.cssApiUrl) {
    return true
  }
  if (font.source === 'imported') {
    return true
  }
  return (font.source === 'system' || font.isSystemFont === true) && hasLocalFontBlob(font.name)
}

const isGoogleFont = (font: Font) => font.source === 'google' || !!font.cssApiUrl

const fontToken = (name: string) => fontTokens.get(name) ?? 0

const isJobCurrent = (job: PreviewJob) =>
  job.session === session
  && fontToken(job.font.name) === job.fontToken
  && visible.has(job.font.name)

const visitor = () => (hasHostContext() ? getHostContext().fileVisitor : undefined)

const removeStyle = (id: string) => {
  styleIds.delete(id)
  if (typeof document === 'undefined') {
    return
  }
  document.getElementById(id)?.remove()
}

const ensureStyle = (name: string, id: string, css: string) => {
  if (typeof document === 'undefined') {
    return
  }
  let style = document.getElementById(id)
  if (!style) {
    style = document.createElement('style')
    style.id = id
    document.head.append(style)
  }
  style.textContent = css
  styleIds.add(id)
  styleByName.set(name, id)
}

const releaseFace = (name: string) => {
  const face = faces.get(name)
  faces.delete(name)
  if (!face || typeof document === 'undefined') {
    return
  }
  document.fonts.delete(face)
}

const clearRow = (name: string) => {
  delete fontPreviewState.families[name]
  delete fontPreviewState.pending[name]
  const id = styleByName.get(name)
  if (id) {
    removeStyle(id)
    styleByName.delete(name)
  }
  releaseFace(name)
}

const showInstant = (font: Font) => {
  delete fontPreviewState.pending[font.name]
  if (font.source === 'system' || font.isSystemFont) {
    fontPreviewState.families[font.name] = formatFontFamily(unwrapFontFamily(font.family))
    return
  }
  fontPreviewState.families[font.name] = font.family
}

const markPending = (font: Font) => {
  if (fontPreviewState.families[font.name]) {
    return
  }
  fontPreviewState.pending[font.name] = true
}

const enqueue = (font: Font) => {
  const index = queue.findIndex((job) => job.font.name === font.name)
  if (index >= 0) {
    queue.splice(index, 1)
  }
  queue.push({
    font,
    text: fontPreviewState.text,
    session,
    fontToken: fontToken(font.name),
  })
  pump()
}

const pump = () => {
  if (pumping) {
    return
  }
  pumping = true
  void runQueue()
}

const runQueue = async () => {
  try {
    while (queue.length > 0) {
      const job = queue.shift()
      if (!job || !isJobCurrent(job)) {
        if (
          job
          && visible.has(job.font.name)
          && !queue.some((item) => item.font.name === job.font.name)
          && activeJob?.font.name !== job.font.name
        ) {
          delete fontPreviewState.pending[job.font.name]
        }
        continue
      }
      activeJob = job
      try {
        await loadJob(job)
      } catch (error) {
        console.warn('load font preview fail. error:', error instanceof Error ? error.message : String(error))
        if (isJobCurrent(job)) {
          delete fontPreviewState.pending[job.font.name]
        }
      } finally {
        if (activeJob === job) {
          activeJob = undefined
        }
      }
      await yieldToMain()
    }
  } finally {
    pumping = false
    if (queue.length > 0) {
      pump()
    }
  }
}

const loadJob = async (job: PreviewJob) => {
  if (isGoogleFont(job.font)) {
    await loadGooglePreview(job)
    return
  }
  await loadFilePreview(job)
}

const loadFilePreview = async (job: PreviewJob) => {
  let buffer: ArrayBuffer | undefined
  try {
    if (job.font.source === 'imported') {
      const files = visitor()
      if (!job.font.opfsPath || !files) {
        delete fontPreviewState.pending[job.font.name]
        return
      }
      const file = await files.readFile(job.font.opfsPath)
      if (!isJobCurrent(job)) {
        return
      }
      buffer = await file.arrayBuffer()
    } else {
      const blob = await localFontReader()?.readLocalFontBlob?.(job.font.name)
      if (!isJobCurrent(job)) {
        return
      }
      if (!blob) {
        showInstant(job.font)
        return
      }
      buffer = await blob.arrayBuffer()
    }
    if (!isJobCurrent(job) || typeof FontFace !== 'function' || typeof document === 'undefined') {
      return
    }
    const family = previewFaceFamily(job.font)
    const face = new FontFace(family, buffer)
    buffer = undefined
    await face.load()
    if (!isJobCurrent(job)) {
      return
    }
    releaseFace(job.font.name)
    document.fonts.add(face)
    faces.set(job.font.name, face)
    if (!isJobCurrent(job)) {
      releaseFace(job.font.name)
      return
    }
    fontPreviewState.families[job.font.name] = `"${family}"`
    delete fontPreviewState.pending[job.font.name]
  } finally {
    buffer = undefined
  }
}

const loadGooglePreview = async (job: PreviewJob) => {
  const css = await fetchFontStylesheet(job.font, { text: job.text, weights: ['400'] })
  if (!isJobCurrent(job) || job.text !== fontPreviewState.text) {
    return
  }
  if (!css) {
    delete fontPreviewState.pending[job.font.name]
    return
  }
  const family = previewFaceFamily(job.font)
  const id = styleIdFor(job.font)
  ensureStyle(job.font.name, id, rewritePreviewFontFamily(css, family))
  if (!isJobCurrent(job) || job.text !== fontPreviewState.text) {
    removeStyle(id)
    styleByName.delete(job.font.name)
    return
  }
  fontPreviewState.families[job.font.name] = `"${family}"`
  delete fontPreviewState.pending[job.font.name]
}

const isSameRequest = (job: PreviewJob, font: Font) =>
  isJobCurrent(job)
  && job.font.name === font.name
  && (!isGoogleFont(font) || job.text === fontPreviewState.text)

const startPreview = (font: Font) => {
  if (!needsQueuedLoad(font)) {
    showInstant(font)
    return
  }
  if (fontPreviewState.families[font.name]) {
    delete fontPreviewState.pending[font.name]
    return
  }
  if ((activeJob && isSameRequest(activeJob, font)) || queue.some((job) => isSameRequest(job, font))) {
    return
  }
  markPending(font)
  enqueue(font)
}

const refreshGooglePreviews = () => {
  for (const font of visible.values()) {
    if (!isGoogleFont(font)) {
      continue
    }
    clearRow(font.name)
    startPreview(font)
  }
}

const persistFontPreviewText = async (text: string) => {
  if (!hasHostContext()) {
    return
  }
  await saveFontPreviewText(getHostContext().storage.kv, text).catch(() => undefined)
}

const isCustomStoredPreview = (value: string) => {
  const trimmed = value.trim()
  return trimmed.length > 0 && trimmed !== LEGACY_FONT_PREVIEW_TEXT
}

export const adoptFontPreviewText = (text: string) => {
  committedText = normalizeFontPreviewText(text)
  fontPreviewState.text = committedText
  ready = true
}

export const applyLocaleFontPreviewText = (text: string) => {
  usesLocaleDefault = true
  const next = normalizeFontPreviewText(text)
  const current = committedText || fontPreviewState.text
  adoptFontPreviewText(next)
  if (next === current) {
    return
  }
  refreshGooglePreviews()
}

export const clearStoredFontPreviewText = async () => {
  if (!hasHostContext()) {
    return
  }
  const stored = await loadFontPreviewText(getHostContext().storage.kv)
  if (!stored) {
    return
  }
  await persistFontPreviewText('')
}

export const loadSavedFontPreviewText = async () => {
  if (ready && !usesLocaleDefault) {
    return committedText || FONT_PREVIEW_DEFAULT
  }
  if (!hasHostContext()) {
    usesLocaleDefault = true
    return ''
  }
  try {
    const stored = await loadFontPreviewText(getHostContext().storage.kv)
    if (!isCustomStoredPreview(stored)) {
      usesLocaleDefault = true
      if (stored.trim() === LEGACY_FONT_PREVIEW_TEXT) {
        await persistFontPreviewText('')
      }
      return ''
    }
    const text = normalizeFontPreviewText(stored)
    const current = committedText || fontPreviewState.text
    usesLocaleDefault = false
    adoptFontPreviewText(text)
    if (text !== current) {
      refreshGooglePreviews()
    }
    return committedText || text
  } catch {
    usesLocaleDefault = true
    return ''
  }
}

export const changeFontPreviewText = async (text: string) => {
  const next = normalizeFontPreviewText(text)
  const current = committedText || fontPreviewState.text
  const wasDefault = usesLocaleDefault
  usesLocaleDefault = false
  if (next === current && !wasDefault) {
    if (!ready) {
      adoptFontPreviewText(next)
    }
    return
  }
  adoptFontPreviewText(next)
  await persistFontPreviewText(next)
  if (next === current) {
    return
  }
  refreshGooglePreviews()
}

export const showFontPreview = (font: Font) => {
  visible.set(font.name, font)
  startPreview(font)
}

export const hideFontPreview = (name: string) => {
  fontTokens.set(name, fontToken(name) + 1)
  visible.delete(name)
  const index = queue.findIndex((job) => job.font.name === name)
  if (index >= 0) {
    queue.splice(index, 1)
  }
  clearRow(name)
}

export const syncFontPreview = (fonts: Font[]) => {
  const names = new Set(fonts.map((font) => font.name))
  for (const name of [...visible.keys()]) {
    if (!names.has(name)) {
      hideFontPreview(name)
    }
  }
}

export const releaseFontPreviews = () => {
  session += 1
  visible.clear()
  queue.splice(0, queue.length)
  for (const name of [...faces.keys()]) {
    releaseFace(name)
  }
  for (const id of styleIds) {
    if (typeof document !== 'undefined') {
      document.getElementById(id)?.remove()
    }
  }
  styleIds.clear()
  styleByName.clear()
  for (const name of Object.keys(fontPreviewState.families)) {
    delete fontPreviewState.families[name]
  }
  for (const name of Object.keys(fontPreviewState.pending)) {
    delete fontPreviewState.pending[name]
  }
}

export const invalidateFontPreviews = () => {
  releaseFontPreviews()
}
