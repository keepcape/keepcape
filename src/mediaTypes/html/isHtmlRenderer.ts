import type { IRenderer } from '@foxycape/core/kernal/IRenderer'
import type { IHtmlRenderer } from '@foxycape/core/mediaTypes/html/renderer/IHtmlRenderer'

export const isHtmlRenderer = (
  renderer: IRenderer | null | undefined,
): renderer is IHtmlRenderer =>
  !!renderer && 'styleProvider' in renderer && 'layout' in renderer
