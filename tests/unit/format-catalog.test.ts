import { describe, expect, it, vi } from 'vitest'
import {
  formatCatalogExtensions,
  formatCatalogExtensionsByFamily,
  formatCatalogIds,
  formatFamilyForExtension,
  formatIdForExtension,
} from '@/mediaTypes/formatCatalog'
import { FORMAT_MODULES, formatModuleById } from '@/mediaTypes/formatModules'
import { registerFormatCapabilities } from '@/mediaTypes/registerFormatCapabilities'
import type { MediaTypeHost } from '@/mediaTypes/MediaTypeHost'
import type { RegisterFormatCapabilitiesPorts } from '@/mediaTypes/registerFormatCapabilities'

vi.mock('@/mediaTypes/html/module', async () => {
  const actual = await vi.importActual<typeof import('@/mediaTypes/html/module')>(
    '@/mediaTypes/html/module',
  )
  return {
    htmlFormatModule: {
      ...actual.htmlFormatModule,
      register: vi.fn(async () => ({ contentTextColorAlpha: 0.8 })),
    },
  }
})

vi.mock('@/mediaTypes/epub/module', async () => {
  const actual = await vi.importActual<typeof import('@/mediaTypes/epub/module')>(
    '@/mediaTypes/epub/module',
  )
  return {
    epubFormatModule: {
      ...actual.epubFormatModule,
      register: vi.fn(async () => ({ contentTextColorAlpha: 0.8 })),
    },
  }
})

vi.mock('@/mediaTypes/pdf/module', async () => {
  const actual = await vi.importActual<typeof import('@/mediaTypes/pdf/module')>(
    '@/mediaTypes/pdf/module',
  )
  return {
    pdfFormatModule: {
      ...actual.pdfFormatModule,
      register: vi.fn(async () => ({})),
    },
  }
})

const unusedPorts = {} as RegisterFormatCapabilitiesPorts
const unusedHost = {} as MediaTypeHost

describe('format catalog modules', () => {
  it('derives catalog ids and extensions from the module list', () => {
    expect(formatCatalogIds()).toEqual(FORMAT_MODULES.map((module) => module.id))
    expect(formatCatalogExtensions()).toEqual(
      FORMAT_MODULES.flatMap((module) => module.catalog.map((entry) => entry.extension)),
    )
    expect(formatIdForExtension('.epub')).toBe('epub')
    expect(formatIdForExtension('AZW3')).toBe('mobi')
    expect(formatFamilyForExtension('.pdf')).toBe('pdf')
    expect(formatFamilyForExtension('.fb2')).toBe('flow')
  })

  it('lists flow extensions from catalog families', () => {
    expect(formatCatalogExtensionsByFamily('flow')).toEqual([
      '.html',
      '.xhtml',
      '.htm',
      '.xml',
      '.epub',
      '.fb2',
      '.mobi',
      '.azw3',
      '.txt',
    ])
    expect(formatCatalogExtensionsByFamily('pdf')).toEqual(['.pdf'])
  })

  it('registers the module that owns the opened extension', async () => {
    const html = formatModuleById('html')
    const epub = formatModuleById('epub')
    const pdf = formatModuleById('pdf')

    await expect(
      registerFormatCapabilities(unusedHost, '.epub', unusedPorts),
    ).resolves.toEqual({ contentTextColorAlpha: 0.8 })
    expect(epub?.register).toHaveBeenCalledTimes(1)
    expect(html?.register).not.toHaveBeenCalled()
    expect(pdf?.register).not.toHaveBeenCalled()

    await expect(
      registerFormatCapabilities(unusedHost, 'pdf', unusedPorts),
    ).resolves.toEqual({})
    expect(pdf?.register).toHaveBeenCalledTimes(1)
  })
})
