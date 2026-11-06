type CreateElOptions = {
  cls?: string
  text?: string
  attr?: Record<string, string>
}

export const createEl = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  options?: CreateElOptions,
): HTMLElementTagNameMap[K] => {
  const el = document.createElement(tag)
  if (options?.cls) {
    el.className = options.cls
  }
  if (options?.text) {
    el.textContent = options.text
  }
  if (options?.attr) {
    for (const [key, value] of Object.entries(options.attr)) {
      el.setAttribute(key, value)
    }
  }
  return el
}

export const createDiv = (options?: CreateElOptions) => createEl('div', options)

export const appendEl = <K extends keyof HTMLElementTagNameMap>(
  parent: HTMLElement,
  tag: K,
  options?: CreateElOptions,
): HTMLElementTagNameMap[K] => {
  const child = createEl(tag, options)
  parent.appendChild(child)
  return child
}

export const emptyEl = (el: HTMLElement) => {
  el.replaceChildren()
}

export const setCssStyles = (el: HTMLElement, styles: Record<string, string>) => {
  Object.assign(el.style, styles)
}

export const setSvgIcon = (el: HTMLElement, svg: string) => {
  emptyEl(el)
  el.insertAdjacentHTML('afterbegin', svg)
}

export const downloadBlob = async (fileName: string, blob: Blob) => {
  const url = URL.createObjectURL(blob)
  try {
    const a = createEl('a')
    a.href = url
    a.download = fileName
    a.click()
  } finally {
    URL.revokeObjectURL(url)
  }
}
