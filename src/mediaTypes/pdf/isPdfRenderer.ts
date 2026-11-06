import type { IPdfRenderer } from '@foxycape/core/mediaTypes/pdf/renderer/IPdfRenderer'

export const isPdfRenderer = (renderer: unknown): renderer is IPdfRenderer =>
  !!renderer && typeof (renderer as { getPageView?: unknown }).getPageView === 'function'
