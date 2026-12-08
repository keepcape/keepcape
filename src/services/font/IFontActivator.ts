import type { Font, FontLoadOptions } from '@foxycape/core/kernal'

/**
 * Loads font CSS and injects it into a document.
 * The caller decides which element uses the font family.
 */
export interface IFontActivator {
  fetchFontStylesheet(font: Font, options?: FontLoadOptions): Promise<string>
  activateFont(ownerDocument: Document, font: Font, options?: FontLoadOptions): Promise<void>
  releaseImportedFont(name: string): void
}
