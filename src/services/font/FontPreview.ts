import type { Font, IFontLoader } from '@foxycape/core/kernal'
import { hash64Hex } from '@foxycape/core/kernal/common/xxh64'
import { yieldToMain } from '@foxycape/core/kernal/web/scheduler'
import type { IFileVisitor } from '@/fileVisitor'
import type { IKVStorage } from '@/storage/IKVStorage'
import { formatFontFamily, unwrapFontFamily } from './fontFamily'
import { loadFontPreviewText, saveFontPreviewText } from './fontStorage'
import type { IFontActivator } from './IFontActivator'
import type { FontPreviewState, IFontPreview } from './IFontPreview'

export const FONT_PREVIEW_DEFAULT = "Make clear what you don't understand."
const LEGACY_FONT_PREVIEW_TEXT = 'Hello, World.'
export const FONT_PREVIEW_MAX_LENGTH = 60
export const FONT_PREVIEW_DIR = 'fonts/preview'

const RTL_TEXT = /[\u0591-\u07FF\uFB1D-\uFDFD\uFE70-\uFEFC]/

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

export type FontPreviewDependencies = {
  activator: IFontActivator
  fileVisitor: IFileVisitor
  fontLoader: IFontLoader
  storage: IKVStorage
  state?: FontPreviewState
}

const previewFaceFamily = (font: Font) => `preview-${fontPreviewFileKey(font)}`

const styleIdFor = (font: Font) => `font-preview-${fontPreviewFileKey(font)}`

const isGoogleFont = (font: Font) => font.source === 'google' || !!font.cssApiUrl

const isCustomStoredPreview = (value: string) => {
  const trimmed = value.trim()
  return trimmed.length > 0 && trimmed !== LEGACY_FONT_PREVIEW_TEXT
}

export class FontPreview implements IFontPreview {
  readonly state: FontPreviewState

  private readonly visible = new Map<string, Font>()
  private readonly queue: PreviewJob[] = []
  private readonly faces = new Map<string, FontFace>()
  private readonly fontTokens = new Map<string, number>()
  private readonly styleIds = new Set<string>()
  private readonly styleByName = new Map<string, string>()

  private committedText = ''
  private ready = false
  private usesLocaleDefault = true
  private session = 0
  private pumping = false
  private activeJob: PreviewJob | undefined

  constructor(private readonly dependencies: FontPreviewDependencies) {
    this.state = dependencies.state ?? {
      text: FONT_PREVIEW_DEFAULT,
      families: {},
      pending: {},
    }
  }

  applyLocaleFontPreviewText(text: string) {
    this.usesLocaleDefault = true
    const next = normalizeFontPreviewText(text)
    const current = this.committedText || this.state.text
    this.adoptFontPreviewText(next)
    if (next === current) {
      return
    }
    this.refreshGooglePreviews()
  }

  async changeFontPreviewText(text: string) {
    const next = normalizeFontPreviewText(text)
    const current = this.committedText || this.state.text
    const wasDefault = this.usesLocaleDefault
    this.usesLocaleDefault = false
    if (next === current && !wasDefault) {
      if (!this.ready) {
        this.adoptFontPreviewText(next)
      }
      return
    }
    this.adoptFontPreviewText(next)
    await this.persistFontPreviewText(next)
    if (next === current) {
      return
    }
    this.refreshGooglePreviews()
  }

  async clearStoredFontPreviewText() {
    const stored = await loadFontPreviewText(this.dependencies.storage)
    if (!stored) {
      return
    }
    await this.persistFontPreviewText('')
  }

  async loadSavedFontPreviewText() {
    if (this.ready && !this.usesLocaleDefault) {
      return this.committedText || FONT_PREVIEW_DEFAULT
    }
    try {
      const stored = await loadFontPreviewText(this.dependencies.storage)
      if (!isCustomStoredPreview(stored)) {
        this.usesLocaleDefault = true
        if (stored.trim() === LEGACY_FONT_PREVIEW_TEXT) {
          await this.persistFontPreviewText('')
        }
        return ''
      }
      const text = normalizeFontPreviewText(stored)
      const current = this.committedText || this.state.text
      this.usesLocaleDefault = false
      this.adoptFontPreviewText(text)
      if (text !== current) {
        this.refreshGooglePreviews()
      }
      return this.committedText || text
    } catch {
      this.usesLocaleDefault = true
      return ''
    }
  }

  showFontPreview(font: Font) {
    this.visible.set(font.name, font)
    this.startPreview(font)
  }

  hideFontPreview(name: string) {
    this.fontTokens.set(name, this.fontToken(name) + 1)
    this.visible.delete(name)
    const index = this.queue.findIndex((job) => job.font.name === name)
    if (index >= 0) {
      this.queue.splice(index, 1)
    }
    this.clearRow(name)
  }

  syncFontPreview(fonts: Font[]) {
    const names = new Set(fonts.map((font) => font.name))
    for (const name of [...this.visible.keys()]) {
      if (!names.has(name)) {
        this.hideFontPreview(name)
      }
    }
  }

  releaseFontPreviews() {
    this.session += 1
    this.visible.clear()
    this.queue.splice(0, this.queue.length)
    for (const name of [...this.faces.keys()]) {
      this.releaseFace(name)
    }
    for (const id of this.styleIds) {
      if (typeof document !== 'undefined') {
        document.getElementById(id)?.remove()
      }
    }
    this.styleIds.clear()
    this.styleByName.clear()
    for (const name of Object.keys(this.state.families)) {
      delete this.state.families[name]
    }
    for (const name of Object.keys(this.state.pending)) {
      delete this.state.pending[name]
    }
  }

  invalidateFontPreviews() {
    this.releaseFontPreviews()
  }

  private adoptFontPreviewText(text: string) {
    this.committedText = normalizeFontPreviewText(text)
    this.state.text = this.committedText
    this.ready = true
  }

  private localFontReader(): LocalFontReader {
    return this.dependencies.fontLoader as LocalFontReader
  }

  private hasLocalFontBlob(name: string) {
    return this.localFontReader().hasLocalFontBlob?.(name) === true
  }

  private needsQueuedLoad(font: Font) {
    if (font.source === 'google' || font.cssApiUrl) {
      return true
    }
    if (font.source === 'imported') {
      return true
    }
    return (font.source === 'system' || font.isSystemFont === true) && this.hasLocalFontBlob(font.name)
  }

  private fontToken(name: string) {
    return this.fontTokens.get(name) ?? 0
  }

  private isJobCurrent(job: PreviewJob) {
    return job.session === this.session
      && this.fontToken(job.font.name) === job.fontToken
      && this.visible.has(job.font.name)
  }

  private removeStyle(id: string) {
    this.styleIds.delete(id)
    if (typeof document === 'undefined') {
      return
    }
    document.getElementById(id)?.remove()
  }

  private ensureStyle(name: string, id: string, css: string) {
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
    this.styleIds.add(id)
    this.styleByName.set(name, id)
  }

  private releaseFace(name: string) {
    const face = this.faces.get(name)
    this.faces.delete(name)
    if (!face || typeof document === 'undefined') {
      return
    }
    document.fonts.delete(face)
  }

  private clearRow(name: string) {
    delete this.state.families[name]
    delete this.state.pending[name]
    const id = this.styleByName.get(name)
    if (id) {
      this.removeStyle(id)
      this.styleByName.delete(name)
    }
    this.releaseFace(name)
  }

  private showInstant(font: Font) {
    delete this.state.pending[font.name]
    if (font.source === 'system' || font.isSystemFont) {
      this.state.families[font.name] = formatFontFamily(unwrapFontFamily(font.family))
      return
    }
    this.state.families[font.name] = font.family
  }

  private markPending(font: Font) {
    if (this.state.families[font.name]) {
      return
    }
    this.state.pending[font.name] = true
  }

  private enqueue(font: Font) {
    const index = this.queue.findIndex((job) => job.font.name === font.name)
    if (index >= 0) {
      this.queue.splice(index, 1)
    }
    this.queue.push({
      font,
      text: this.state.text,
      session: this.session,
      fontToken: this.fontToken(font.name),
    })
    this.pump()
  }

  private pump() {
    if (this.pumping) {
      return
    }
    this.pumping = true
    void this.runQueue()
  }

  private async runQueue() {
    try {
      while (this.queue.length > 0) {
        const job = this.queue.shift()
        if (!job || !this.isJobCurrent(job)) {
          if (
            job
            && this.visible.has(job.font.name)
            && !this.queue.some((item) => item.font.name === job.font.name)
            && this.activeJob?.font.name !== job.font.name
          ) {
            delete this.state.pending[job.font.name]
          }
          continue
        }
        this.activeJob = job
        try {
          await this.loadJob(job)
        } catch (error) {
          console.warn('load font preview fail. error:', error instanceof Error ? error.message : String(error))
          if (this.isJobCurrent(job)) {
            delete this.state.pending[job.font.name]
          }
        } finally {
          if (this.activeJob === job) {
            this.activeJob = undefined
          }
        }
        await yieldToMain()
      }
    } finally {
      this.pumping = false
      if (this.queue.length > 0) {
        this.pump()
      }
    }
  }

  private async loadJob(job: PreviewJob) {
    if (isGoogleFont(job.font)) {
      await this.loadGooglePreview(job)
      return
    }
    await this.loadFilePreview(job)
  }

  private async loadFilePreview(job: PreviewJob) {
    let buffer: ArrayBuffer | undefined
    try {
      if (job.font.source === 'imported') {
        if (!job.font.opfsPath) {
          delete this.state.pending[job.font.name]
          return
        }
        const file = await this.dependencies.fileVisitor.readFile(job.font.opfsPath)
        if (!this.isJobCurrent(job)) {
          return
        }
        buffer = await file.arrayBuffer()
      } else {
        const blob = await this.localFontReader().readLocalFontBlob?.(job.font.name)
        if (!this.isJobCurrent(job)) {
          return
        }
        if (!blob) {
          this.showInstant(job.font)
          return
        }
        buffer = await blob.arrayBuffer()
      }
      if (!this.isJobCurrent(job) || typeof FontFace !== 'function' || typeof document === 'undefined') {
        return
      }
      const family = previewFaceFamily(job.font)
      const face = new FontFace(family, buffer)
      buffer = undefined
      await face.load()
      if (!this.isJobCurrent(job)) {
        return
      }
      this.releaseFace(job.font.name)
      document.fonts.add(face)
      this.faces.set(job.font.name, face)
      if (!this.isJobCurrent(job)) {
        this.releaseFace(job.font.name)
        return
      }
      this.state.families[job.font.name] = `"${family}"`
      delete this.state.pending[job.font.name]
    } finally {
      buffer = undefined
    }
  }

  private async loadGooglePreview(job: PreviewJob) {
    const css = await this.dependencies.activator.fetchFontStylesheet(job.font, { text: job.text, weights: ['400'] })
    if (!this.isJobCurrent(job) || job.text !== this.state.text) {
      return
    }
    if (!css) {
      delete this.state.pending[job.font.name]
      return
    }
    const family = previewFaceFamily(job.font)
    const id = styleIdFor(job.font)
    this.ensureStyle(job.font.name, id, rewritePreviewFontFamily(css, family))
    if (!this.isJobCurrent(job) || job.text !== this.state.text) {
      this.removeStyle(id)
      this.styleByName.delete(job.font.name)
      return
    }
    this.state.families[job.font.name] = `"${family}"`
    delete this.state.pending[job.font.name]
  }

  private isSameRequest(job: PreviewJob, font: Font) {
    return this.isJobCurrent(job)
      && job.font.name === font.name
      && (!isGoogleFont(font) || job.text === this.state.text)
  }

  private startPreview(font: Font) {
    if (!this.needsQueuedLoad(font)) {
      this.showInstant(font)
      return
    }
    if (this.state.families[font.name]) {
      delete this.state.pending[font.name]
      return
    }
    if ((this.activeJob && this.isSameRequest(this.activeJob, font)) || this.queue.some((job) => this.isSameRequest(job, font))) {
      return
    }
    this.markPending(font)
    this.enqueue(font)
  }

  private refreshGooglePreviews() {
    for (const font of this.visible.values()) {
      if (!isGoogleFont(font)) {
        continue
      }
      this.clearRow(font.name)
      this.startPreview(font)
    }
  }

  private async persistFontPreviewText(text: string) {
    await saveFontPreviewText(this.dependencies.storage, text).catch(() => undefined)
  }
}
