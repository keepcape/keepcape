import { IMAGE_ICONS } from '../imageIcons'
import { appendEl, createDiv, createEl, setSvgIcon } from '../dom'

export const LENS_BUTTON_SIZE_PX = 32
export const LENS_GAP_PX = 6
export const LENS_TOOLBAR_WIDTH_PX = LENS_BUTTON_SIZE_PX * 2 + LENS_GAP_PX
export const LENS_INSET_PX = 12
export const HIDE_LENS_DELAY_MS = 50

export type ImageLensToolbarLabels = {
  browse: string
  more: string
  collect: string
  uncollect: string
  download: string
  copy: string
  askAi: string
}

export type ImageLensToolbarHandlers = {
  onBrowse: () => void
  onCollect: () => void
  onDownload: () => void
  onCopy: () => void
  onAskAi: () => void
  onPointerEnter?: () => void
  onPointerLeave?: () => void
}

export type ImageLensToolbarOptions = {
  fixed?: boolean
  labels: ImageLensToolbarLabels
  handlers: ImageLensToolbarHandlers
}

export type ImageLensToolbar = {
  root: HTMLElement
  browseButton: HTMLButtonElement
  moreWrap: HTMLElement
  moreButton: HTMLButtonElement
  collectButton: HTMLButtonElement
  downloadButton: HTMLButtonElement
  copyButton: HTMLButtonElement
  askAiButton: HTMLButtonElement
  closeMoreMenu: () => void
  applyLabels: (labels: ImageLensToolbarLabels) => void
  applyCollectState: (collected: boolean) => void
}

const createMenuItem = (
  icon: 'collect' | 'download' | 'copy' | 'askAi',
  fallbackLabel: string,
) => {
  const button = createEl('button', {
    cls: 'keepcape-image-menu__item clickable-icon',
    attr: { type: 'button', role: 'menuitem' },
  })
  setSvgIcon(button, IMAGE_ICONS[icon])
  appendEl(button, 'span', {
    cls: 'keepcape-image-menu__label',
    text: fallbackLabel,
  })
  return button
}

const setMenuItemLabel = (button: HTMLButtonElement, label: string) => {
  button.setAttribute('aria-label', label)
  const text = button.querySelector('.keepcape-image-menu__label')
  if (text) {
    text.textContent = label
  }
}

export const applyImageLensLabels = (
  toolbar: Pick<
    ImageLensToolbar,
    | 'browseButton'
    | 'moreButton'
    | 'collectButton'
    | 'downloadButton'
    | 'copyButton'
    | 'askAiButton'
  >,
  labels: ImageLensToolbarLabels,
  collected = false,
) => {
  toolbar.browseButton.setAttribute('aria-label', labels.browse)
  toolbar.moreButton.setAttribute('aria-label', labels.more)
  setMenuItemLabel(toolbar.collectButton, collected ? labels.uncollect : labels.collect)
  setMenuItemLabel(toolbar.downloadButton, labels.download)
  setMenuItemLabel(toolbar.copyButton, labels.copy)
  setMenuItemLabel(toolbar.askAiButton, labels.askAi)
}

export const createImageLensToolbar = (options: ImageLensToolbarOptions): ImageLensToolbar => {
  const rootClass = options.fixed
    ? 'keepcape-image-toolbar keepcape-image-toolbar--fixed'
    : 'keepcape-image-toolbar'
  const root = createDiv({ cls: rootClass })
  let currentLabels = options.labels
  let isCollected = false

  const moreWrap = appendEl(root, 'div', { cls: 'keepcape-image-more-wrap' })

  const moreButton = appendEl(moreWrap, 'button', {
    cls: 'clickable-icon keepcape-image-lens keepcape-image-lens--more',
    attr: { type: 'button' },
  })
  setSvgIcon(moreButton, IMAGE_ICONS.moreVertical)

  const menuEl = appendEl(moreWrap, 'div', { cls: 'keepcape-image-menu' })
  menuEl.setAttribute('role', 'menu')

  const collectButton = createMenuItem('collect', options.labels.collect)
  const downloadButton = createMenuItem('download', options.labels.download)
  const copyButton = createMenuItem('copy', options.labels.copy)
  const askAiButton = createMenuItem('askAi', options.labels.askAi)
  menuEl.appendChild(copyButton)
  menuEl.appendChild(downloadButton)
  menuEl.appendChild(collectButton)
  menuEl.appendChild(askAiButton)

  const browseButton = appendEl(root, 'button', {
    cls: 'clickable-icon keepcape-image-lens keepcape-image-lens--browse',
    attr: { type: 'button' },
  })
  setSvgIcon(browseButton, IMAGE_ICONS.browse)

  const closeMoreMenu = () => {
    moreWrap.classList.remove('is-open')
  }

  const applyCollectState = (collected: boolean) => {
    isCollected = collected
    const label = collected ? currentLabels.uncollect : currentLabels.collect
    const labelEl = collectButton.querySelector('.keepcape-image-menu__label')
    setSvgIcon(collectButton, collected ? IMAGE_ICONS.collectFilled : IMAGE_ICONS.collect)
    if (labelEl) {
      collectButton.appendChild(labelEl)
    } else {
      appendEl(collectButton, 'span', { cls: 'keepcape-image-menu__label', text: label })
    }
    setMenuItemLabel(collectButton, label)
  }

  if (options.handlers.onPointerEnter) {
    root.addEventListener('mouseenter', options.handlers.onPointerEnter)
  }
  if (options.handlers.onPointerLeave) {
    root.addEventListener('mouseleave', options.handlers.onPointerLeave)
  }

  browseButton.addEventListener('click', (e) => {
    e.preventDefault()
    e.stopPropagation()
    options.handlers.onBrowse()
  })

  moreButton.addEventListener('click', (e) => {
    e.preventDefault()
    e.stopPropagation()
    moreWrap.classList.toggle('is-open')
  })

  collectButton.addEventListener('click', (e) => {
    e.preventDefault()
    e.stopPropagation()
    options.handlers.onCollect()
  })

  downloadButton.addEventListener('click', (e) => {
    e.preventDefault()
    e.stopPropagation()
    options.handlers.onDownload()
  })

  copyButton.addEventListener('click', (e) => {
    e.preventDefault()
    e.stopPropagation()
    options.handlers.onCopy()
  })

  askAiButton.addEventListener('click', (e) => {
    e.preventDefault()
    e.stopPropagation()
    options.handlers.onAskAi()
  })

  const toolbar: ImageLensToolbar = {
    root,
    browseButton,
    moreWrap,
    moreButton,
    collectButton,
    downloadButton,
    copyButton,
    askAiButton,
    closeMoreMenu,
    applyLabels: (labels) => {
      currentLabels = labels
      applyImageLensLabels(toolbar, labels, isCollected)
    },
    applyCollectState,
  }
  applyImageLensLabels(toolbar, options.labels)
  return toolbar
}
