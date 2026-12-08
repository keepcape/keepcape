import type { Font } from '@foxycape/core/kernal'

export type FontPreviewState = {
  text: string
  families: Record<string, string>
  pending: Record<string, true>
}

export interface IFontPreview {
  readonly state: FontPreviewState
  applyLocaleFontPreviewText(text: string): void
  changeFontPreviewText(text: string): Promise<void>
  clearStoredFontPreviewText(): Promise<void>
  loadSavedFontPreviewText(): Promise<string>
  showFontPreview(font: Font): void
  hideFontPreview(name: string): void
  syncFontPreview(fonts: Font[]): void
  releaseFontPreviews(): void
  invalidateFontPreviews(): void
}
