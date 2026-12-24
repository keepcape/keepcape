import {
  asAugmentedCanvasContext,
  callOriginalDrawImage,
  storeBoundOriginal,
  type DrawImageArgs,
  type PdfAugmentedCanvasContext,
} from './canvasContextHooks'

export type PdfPaintMethod =
  | 'fill'
  | 'fillRect'
  | 'fillText'
  | 'stroke'
  | 'strokeRect'
  | 'strokeText'

export type PdfPaintHandler = (
  ctx: PdfAugmentedCanvasContext,
  args: unknown[],
  next: () => void,
) => void

export type PdfDrawImageHandler = (
  ctx: PdfAugmentedCanvasContext,
  args: DrawImageArgs,
  next: () => void,
) => void

type PipelineState = {
  drawImageHandlers: PdfDrawImageHandler[]
  paintHandlers: Record<PdfPaintMethod, PdfPaintHandler[]>
}

const pipelines = new WeakMap<CanvasRenderingContext2D, PipelineState>()

const PAINT_METHODS: PdfPaintMethod[] = [
  'fill',
  'fillRect',
  'fillText',
  'stroke',
  'strokeRect',
  'strokeText',
]

const ORIGINAL_PAINT_KEYS = {
  fill: 'originalFill',
  fillRect: 'originalFillRect',
  fillText: 'originalFillText',
  stroke: 'originalStroke',
  strokeRect: 'originalStrokeRect',
  strokeText: 'originalStrokeText',
} as const

const emptyPaintHandlers = (): Record<PdfPaintMethod, PdfPaintHandler[]> => ({
  fill: [],
  fillRect: [],
  fillText: [],
  stroke: [],
  strokeRect: [],
  strokeText: [],
})

const runPaintHandlers = (
  ctx: PdfAugmentedCanvasContext,
  method: PdfPaintMethod,
  args: unknown[],
) => {
  const state = pipelines.get(ctx)
  const original = ctx[ORIGINAL_PAINT_KEYS[method]] as ((...inner: unknown[]) => void) | undefined
  const next = () => {
    original?.(...args)
  }
  const handlers = state?.paintHandlers[method] ?? []
  if (handlers.length === 0) {
    next()
    return
  }
  let index = 0
  const step = () => {
    const handler = handlers[index]
    index += 1
    if (!handler) {
      next()
      return
    }
    handler(ctx, args, step)
  }
  step()
}

const runDrawImageHandlers = (ctx: PdfAugmentedCanvasContext, args: DrawImageArgs) => {
  const state = pipelines.get(ctx)
  const next = () => {
    callOriginalDrawImage(ctx, args)
  }
  const handlers = state?.drawImageHandlers ?? []
  if (handlers.length === 0) {
    next()
    return
  }
  let index = 0
  let painted = false
  const paint = () => {
    if (painted) {
      return
    }
    painted = true
    next()
  }
  const step = () => {
    const handler = handlers[index]
    index += 1
    if (!handler) {
      paint()
      return
    }
    handler(ctx, args, step)
  }
  step()
}

export const installPdfCanvasPipeline = (canvasContext: CanvasRenderingContext2D) => {
  const existing = pipelines.get(canvasContext)
  if (existing) {
    return existing
  }
  const ctx = asAugmentedCanvasContext(canvasContext)
  const state: PipelineState = {
    drawImageHandlers: [],
    paintHandlers: emptyPaintHandlers(),
  }
  pipelines.set(canvasContext, state)
  storeBoundOriginal(ctx, 'originalDrawImage')
  canvasContext.drawImage = ((...args: DrawImageArgs) => {
    runDrawImageHandlers(ctx, args)
  }) as typeof canvasContext.drawImage
  for (const method of PAINT_METHODS) {
    storeBoundOriginal(ctx, ORIGINAL_PAINT_KEYS[method])
    ;(canvasContext as unknown as Record<string, unknown>)[method] = (...args: unknown[]) => {
      runPaintHandlers(ctx, method, args)
    }
  }
  return state
}

export const beginPdfCanvasPage = (canvasContext: CanvasRenderingContext2D) => {
  const state = installPdfCanvasPipeline(canvasContext)
  state.drawImageHandlers = []
  state.paintHandlers = emptyPaintHandlers()
  return state
}

export const registerPdfDrawImageHandler = (
  canvasContext: CanvasRenderingContext2D,
  handler: PdfDrawImageHandler,
) => {
  const state = installPdfCanvasPipeline(canvasContext)
  state.drawImageHandlers.push(handler)
}

export const registerPdfPaintHandler = (
  canvasContext: CanvasRenderingContext2D,
  method: PdfPaintMethod,
  handler: PdfPaintHandler,
) => {
  const state = installPdfCanvasPipeline(canvasContext)
  state.paintHandlers[method].push(handler)
}
