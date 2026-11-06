import {
  EventNames,
  type Font,
  type FontLoadOptions,
  type IDocument,
  type IFontLoader,
  type IFontProvider,
  type ILogger,
} from '@foxycape/core/kernal'
import type { IHtmlDocument } from '@foxycape/core/mediaTypes/html/renderer/IHtmlDocument'
import type { IHtmlRenderer } from '@foxycape/core/mediaTypes/html/renderer/IHtmlRenderer'
import { HtmlSettings } from '@foxycape/core/mediaTypes/html/HtmlSettings'
import { ContentCssVariables } from '@foxycape/core/mediaTypes/html/renderer/style/ContentCssVariables'
import { activateFont } from '@/services/font/fontActivator'
import { formatFontFamily, unwrapFontFamily } from '@/services/font/fontFamily'
import { getHostContext } from '@/hostContext'
import { fontFromRecord, loadCurrentFontRecord, saveCurrentFontRecord } from './fontStorage'
import { uniqueGlyphText } from './uniqueGlyphText'
import { IDocumentFontProvider } from '@/services/font/IDocumentFontProvider'

export type HtmlFontHost = {
  fontProvider: HtmlFontProvider
}

export const hasFontProvider = (value: unknown): value is HtmlFontHost =>
  !!value && typeof (value as HtmlFontHost).fontProvider?.getCurrentFont === 'function'

const toErrorMessage = (error: unknown) => {
  if (error instanceof Error) {
    return error.message
  }
  return String(error)
}

/**
 * Reader usage of the shared font catalog.
 * It remembers the font used while reading and applies that font to reader documents.
 */
export class HtmlFontProvider implements IDocumentFontProvider {
  private readonly logger: ILogger
  private readonly loader: IFontLoader
  private currentFont: Font | undefined
  private attached = false
  private applyingCatalogChange = false

  constructor(protected readonly renderer: IHtmlRenderer) {
    this.logger = this.renderer.owner.loggerFactory.getLogger(this.constructor.name)
    this.loader = getHostContext().fontLoader
  }

  async initialize(): Promise<void> {
    if (this.attached) {
      return
    }
    this.attached = true
    await this.loader.initialize()
    await this.restoreCurrentFont()
    this.loader.addChangeListener(this.onCatalogChange)
  }

  async getCurrentFont(): Promise<Font> {
    if (this.currentFont) {
      return this.currentFont
    }
    const fontName = this.renderer.styleProvider.getVariableValue(ContentCssVariables.FontFamily) || 'default'
    return this.loader.getFont(fontName)
  }

  async changeFont(font: Font | string, options?: FontLoadOptions): Promise<void> {
    const changingFont = typeof font === 'string' ? await this.loader.getFont(font) : font
    this.loader.addFont(changingFont)
    this.currentFont = changingFont
    const visibleDocuments = this.renderer.getVisibleDocuments()
    for (const doc of visibleDocuments) {
      const ownerDocument = doc.getContentContainer()?.ownerDocument
      if (ownerDocument) {
        await activateFont(ownerDocument, changingFont, await this.withDocumentText(doc, changingFont, options))
      }
    }
    const loadedDocuments = this.renderer.getLoadedDocuments()
    for (const doc of loadedDocuments) {
      if (visibleDocuments.indexOf(doc) >= 0) {
        continue
      }
      const ownerDocument = doc.getContentContainer()?.ownerDocument
      if (ownerDocument) {
        await activateFont(ownerDocument, changingFont, await this.withDocumentText(doc, changingFont, options))
      }
    }
    await this.renderer.styleProvider.changeStyle(
      ContentCssVariables.FontFamily,
      this.getFontFamilyVariable(changingFont),
    )
    await this.persistCurrentFont(changingFont)
    this.renderer.owner.events.emit(EventNames.FontChange, changingFont)
  }

  async activateFont(doc: IDocument, options?: FontLoadOptions): Promise<void> {
    let contentContainer = doc.getContentContainer()
    if (!contentContainer) {
      contentContainer = await (doc as IHtmlDocument).getVirtualContentContainer()
    }
    const ownerDocument = contentContainer?.ownerDocument
    if (!ownerDocument) {
      return
    } 
    const currentFont = await this.getCurrentFont()
    this.syncFontFamilyToDocument(ownerDocument, currentFont)
    await activateFont(ownerDocument, currentFont, await this.withDocumentText(doc, currentFont, options))
  }

  async dispose(): Promise<void> {
    this.loader.removeChangeListener(this.onCatalogChange)
    this.attached = false
  }

  private onCatalogChange = () => {
    void this.ensureCurrentFontStillExists()
  }

  private ensureCurrentFontStillExists = async () => {
    if (this.applyingCatalogChange) {
      return
    }
    const current = this.currentFont
    if (!current || current.isDefault || current.name === 'default') {
      return
    }
    const resolved = await this.loader.getFont(current.name)
    if (resolved.name === current.name) {
      return
    }
    this.applyingCatalogChange = true
    try {
      await this.changeFont('default')
    } finally {
      this.applyingCatalogChange = false
    }
  }

  private async withDocumentText(doc: IDocument, font: Font, options?: FontLoadOptions): Promise<FontLoadOptions | undefined> {
    if (!font.cssApiUrl || options?.text) {
      return options
    }
    try {
      const text = uniqueGlyphText(await doc.getText())
      if (!text) {
        return options
      }
      return { ...options, text }
    } catch (error) {
      this.logger.warn('collect font subset text fail. error:', toErrorMessage(error))
      return options
    }
  }

  private async restoreCurrentFont() {
    const record = await loadCurrentFontRecord(getHostContext().storage.kv)
    if (!record) {
      this.currentFont = await this.loader.getFont('default')
      return
    }
    const font = fontFromRecord(record)
    this.loader.addFont(font)
    this.currentFont = font
    this.applyCurrentFontVariable(font)
  }

  private getFontFamilyVariable(font: Font) {
    if (font.source === 'default' || font.isDefault) {
      return font.family
    }
    return formatFontFamily(unwrapFontFamily(font.family))
  }

  private applyCurrentFontVariable(font: Font) {
    const family = this.getFontFamilyVariable(font)
    this.renderer.styleProvider.getCurrentVariables().set(ContentCssVariables.FontFamily, family)
    return family
  }

  private syncFontFamilyToDocument(ownerDocument: Document, font: Font) {
    const family = this.applyCurrentFontVariable(font)
    const documentElement = ownerDocument.documentElement
    documentElement.style.setProperty(ContentCssVariables.FontFamily, family)
    documentElement.classList.toggle(
      HtmlSettings.UserSpecifiedFontClassName,
      ContentCssVariables.isUserSpecifiedFontFamily(family),
    )
  }

  private async persistCurrentFont(font: Font) {
    try {
      await saveCurrentFontRecord(getHostContext().storage.kv, font)
    } catch (error) {
      this.logger.warn('persist current font fail. error:', toErrorMessage(error))
    }
  }
}
