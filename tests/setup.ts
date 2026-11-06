import { config } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { afterEach } from 'vitest'

if (typeof globalThis.DOMMatrix === 'undefined') {
  globalThis.DOMMatrix = class DOMMatrix {
    a = 1
    b = 0
    c = 0
    d = 1
    e = 0
    f = 0

    constructor(init?: string | Iterable<number>) {
      const values = typeof init === 'string'
        ? init.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi)?.map(Number)
        : init
          ? [...init]
          : undefined
      if (!values || values.length < 6) {
        return
      }
      this.a = values[0] ?? 1
      this.b = values[1] ?? 0
      this.c = values[2] ?? 0
      this.d = values[3] ?? 1
      this.e = values[4] ?? 0
      this.f = values[5] ?? 0
    }
  } as unknown as typeof DOMMatrix
}

config.global.plugins = [createPinia()]

if (typeof document !== 'undefined' && !document.getElementById('overlay-root')) {
  const overlayRoot = document.createElement('div')
  overlayRoot.id = 'overlay-root'
  document.body.appendChild(overlayRoot)
}

afterEach(() => {
  document.getElementById('overlay-root')?.replaceChildren()
})
