import { HtmlSettings } from '@foxycape/core/mediaTypes/html/HtmlSettings'
import { applyRendererLayoutClass, applyRootDirectionClass } from '@foxycape/core/mediaTypes/html/renderer/layout/applyLayoutClasses'
import { HOST_LAYOUT_CSS } from '@foxycape/core/mediaTypes/html/renderer/layout/css/hostLayoutCss'
import {
  freezePageStripForRouteChange,
  unfreezePageStripForRouteChange,
  waitForPageStripPaint,
} from '@foxycape/core/mediaTypes/html/renderer/layout/pageStripRouteChange'
import { getLayoutGeometry } from '@foxycape/core/mediaTypes/html/renderer/layout/resolveLayoutRoute'
import {
  readFollowStartTranslate,
  resolveFollowStartCss,
  toFollowTranslateCss,
} from '@/mediaTypes/html/flip/gesturePageTurning'
import type {
  PageTurnDirection,
  PageTurnFlickerApi,
  PageTurnFlickerReport,
  PageTurnSample,
} from './pageTurnFlickerApi'

const PAGE_WIDTH = 400
const PAGE_HEIGHT = 600
const PAGE_COUNT = 3
const PAGE_STEP = 400

const host = document.querySelector('#host') as HTMLElement
const root = document.createElement('div')
const renderer = document.createElement('div')
const contents = document.createElement('div')
const shadow = document.createElement('div')
const transform = document.createElement('div')
const pages: HTMLElement[] = []

let direction: PageTurnDirection = 'ltr'
let currentPage = 3

const options = () => ({
  flipMode: 'page' as const,
  writingMode: 'horizontal-tb' as const,
  direction,
})

const geometry = () => getLayoutGeometry(options())

const injectHostCss = () => {
  const style = document.createElement('style')
  style.textContent = `${HOST_LAYOUT_CSS}
    html, body { margin: 0; background: #111; }
    #host { padding: 24px; }
    .file-content-container {
      width: ${PAGE_WIDTH}px;
      height: ${PAGE_HEIGHT}px;
      box-sizing: border-box;
      display: flex;
      align-items: center;
      justify-content: center;
      font: 48px/1 sans-serif;
    }
    .file-content-container[data-page="1"] { background: #c45c26; color: #fff; }
    .file-content-container[data-page="2"] { background: #2b6cb0; color: #fff; }
    .file-content-container[data-page="3"] { background: #2f855a; color: #fff; }
  `
  document.head.appendChild(style)
}

const applyViewportVars = () => {
  renderer.style.setProperty('--content-column-gap', '0px')
  renderer.style.setProperty('--content-background', '#fff')
  renderer.style.setProperty('--column-rule-color', 'transparent')
  renderer.style.setProperty('--reader-viewport-height', `${PAGE_HEIGHT}px`)
  renderer.style.setProperty('--scroll-element-overflow', 'hidden')
  renderer.style.setProperty('--scroll-element-overflow-x', 'hidden')
  renderer.style.setProperty('--content-wrapper-margin-top', '0px')
  renderer.style.setProperty('--content-wrapper-margin-bottom', '0px')
  renderer.style.setProperty('--content-wrapper-gap', '0px')
  renderer.style.setProperty('--content-wrapper-min-width', `${PAGE_WIDTH}px`)
  renderer.style.setProperty('--content-wrapper-height', `${PAGE_HEIGHT}px`)
  renderer.style.setProperty('--content-wrapper-padding', '0px')
  renderer.style.setProperty('--contents-container-width', `${PAGE_WIDTH}px`)
  renderer.style.setProperty('--contents-container-padding', '0')
  renderer.style.width = `${PAGE_WIDTH}px`
  renderer.style.height = `${PAGE_HEIGHT}px`
  renderer.style.overflow = 'hidden'
}

const applyRouteClasses = () => {
  const next = geometry()
  applyRootDirectionClass(root, next)
  applyRendererLayoutClass(renderer, next)
}

const pageBox = () => {
  const page = pages[0]
  return {
    offsetLeft: page.offsetLeft,
    contentWidth: page.offsetWidth,
    containerWidth: transform.offsetWidth,
  }
}

const applyPageTransform = (pageNumber: number) => {
  currentPage = pageNumber
  const next = geometry()
  const length = next.getPageTransformOffset(pageBox(), pageNumber, PAGE_STEP)
  transform.setAttribute('data-target-transform', `${length}`)
  transform.style.transition = 'none'
  transform.style.transform = next.getPageTranslateCss(length)
}

const currentPageLeft = () => pages[currentPage - 1].getBoundingClientRect().left

const takeSample = (): PageTurnSample => ({
  left: currentPageLeft(),
  transform: transform.style.transform,
})

const toReport = (samples: PageTurnSample[]): PageTurnFlickerReport => {
  let maxJump = 0
  for (let index = 1; index < samples.length; index += 1) {
    maxJump = Math.max(maxJump, Math.abs(samples[index].left - samples[index - 1].left))
  }
  return { maxJump, samples }
}

const nextFrame = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => resolve())
  })

const sampleIdle = async (frames = 20) => {
  const samples: PageTurnSample[] = []
  for (let index = 0; index < frames; index += 1) {
    await nextFrame()
    samples.push(takeSample())
  }
  return toReport(samples)
}

const sampleSwipe = async (deltaX: number) => {
  const next = geometry()
  const samples = [takeSample()]
  const start = readFollowStartTranslate(transform, next)
  const locked = resolveFollowStartCss(transform.getAttribute('data-target-transform'), start, next)
  if (transform.style.transform !== locked) {
    transform.style.transform = locked
  }
  await nextFrame()
  samples.push(takeSample())
  const steps = 8
  for (let index = 1; index <= steps; index += 1) {
    transform.style.transform = toFollowTranslateCss(start + (deltaX * index) / steps, 'x')
    await nextFrame()
    samples.push(takeSample())
  }
  return toReport(samples)
}

const setDirection = async (nextDirection: PageTurnDirection) => {
  if (nextDirection === direction) {
    return
  }
  freezePageStripForRouteChange(renderer)
  direction = nextDirection
  applyRouteClasses()
  applyPageTransform(currentPage)
  await waitForPageStripPaint()
  unfreezePageStripForRouteChange(renderer)
  await waitForPageStripPaint()
}

const build = () => {
  injectHostCss()
  root.className = 'root'
  renderer.className = 'renderer'
  contents.className = HtmlSettings.ContentsContainerCssName
  shadow.className = HtmlSettings.ContentsShadowContainerCssName
  transform.className = HtmlSettings.TransformContainerCssName
  applyViewportVars()
  for (let page = 1; page <= PAGE_COUNT; page += 1) {
    const item = document.createElement('div')
    item.className = HtmlSettings.FileContentContainerClassName
    item.dataset.page = `${page}`
    item.textContent = `${page}`
    pages.push(item)
    transform.appendChild(item)
  }
  shadow.appendChild(transform)
  contents.appendChild(shadow)
  renderer.appendChild(contents)
  root.appendChild(renderer)
  host.appendChild(root)
  applyRouteClasses()
  applyPageTransform(currentPage)
}

build()

const api: PageTurnFlickerApi = {
  ready: async () => {
    await waitForPageStripPaint()
  },
  setDirection,
  goToPage: applyPageTransform,
  sampleIdle,
  sampleSwipe,
  snapshot: () => ({
    direction,
    transform: transform.style.transform,
    target: transform.getAttribute('data-target-transform') ?? '',
    pageLeft: currentPageLeft(),
  }),
}

window.__pageTurnFlicker = api
