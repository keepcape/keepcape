import { afterEach, describe, expect, it } from 'vitest'
import { ContentCssVariables } from '@foxycape/core/mediaTypes/html/renderer/style/ContentCssVariables'
import {
  CustomHtmlOptions,
  getDefaultContentsShadowMargin,
  initializeCustomHtmlOptionDefaults,
} from '@/mediaTypes/html/CustomHtmlOptions'
import type { IKVStorage } from '@/storage/IKVStorage'
import { FORMAT_SETTINGS_TABLE } from '@/storage/formatSettingsTable'
import { RESOURCE_SETTINGS_TABLE } from '@/storage/resourceSettings'
import {
  FLOW_FORMAT_KEY,
  FlowFormatStore,
  applyBookFlowFormat,
  applyFlowFormat,
  diffBookFlowFormat,
  diffFlowFormat,
  pickFlowFormatStyles,
} from '@/mediaTypes/html/format/flowFormat'
import {
  PDF_FORMAT_KEY,
  PdfFormatStore,
  applyPdfFormat,
  diffPdfFormat,
} from '@/mediaTypes/pdf/format/pdfFormat'

class MemoryStorage implements IKVStorage {
  private readonly tables = new Map<string, Map<string, unknown>>()

  get dbName() {
    return 'memory'
  }

  private table(name: string) {
    let current = this.tables.get(name)
    if (!current) {
      current = new Map()
      this.tables.set(name, current)
    }
    return current
  }

  async get<T>(tableName: string, key: string) {
    return this.table(tableName).get(key) as T
  }

  async find<T>() {
    return undefined as T
  }

  async filter<T>() {
    return [] as T[]
  }

  async getAll<T>(tableName: string) {
    return new Map(this.table(tableName)) as Map<string, T>
  }

  async set<T>(tableName: string, key: string, content: T) {
    this.table(tableName).set(key, content)
  }

  async count(tableName: string) {
    return this.table(tableName).size
  }

  async delete(tableName: string, key: string) {
    this.table(tableName).delete(key)
  }

  async dropDb() {
    this.tables.clear()
  }

  async dropTable(tableName: string) {
    this.tables.delete(tableName)
  }

  async getTableNames() {
    return [...this.tables.keys()]
  }

  async dispose() {}
}

describe('diffFlowFormat', () => {
  it('stores only changed html options and styles', () => {
    const record = diffFlowFormat(
      { flipMode: 'page', contentsShadowMargin: 32, enableViewHtmlImages: false },
      {
        [ContentCssVariables.FontSize]: '22px',
        [ContentCssVariables.FontFamily]: 'Georgia',
        [ContentCssVariables.FontWeight]: 'normal',
      },
    )
    expect(record.flipMode).toBe('page')
    expect(record.contentsShadowMargin).toBe(32)
    expect(record.enableViewHtmlImages).toBe(false)
    expect(record.styles).toEqual({ [ContentCssVariables.FontSize]: '22px' })
    expect(record.styles?.[ContentCssVariables.FontFamily]).toBeUndefined()
    expect(record.styles?.[ContentCssVariables.FontWeight]).toBeUndefined()
  })

  it('omits fields that match defaults after reset', () => {
    const record = diffFlowFormat(new CustomHtmlOptions(), {
      [ContentCssVariables.FontSize]: '20px',
    }, 'default')
    expect(record).toEqual({})
  })

  describe('when the host overrides the default font size', () => {
    afterEach(() => {
      ContentCssVariables.initializeDefaultVariables({
        [ContentCssVariables.FontSize]: '20px',
      })
    })

    it('omits the overridden 18px default and persists 20px', () => {
      ContentCssVariables.initializeDefaultVariables({
        [ContentCssVariables.FontSize]: '18px',
      })
      expect(pickFlowFormatStyles({ [ContentCssVariables.FontSize]: '18px' })).toBeUndefined()
      expect(pickFlowFormatStyles({ [ContentCssVariables.FontSize]: '20px' })).toEqual({
        [ContentCssVariables.FontSize]: '20px',
      })
      expect(diffFlowFormat(new CustomHtmlOptions(), {
        [ContentCssVariables.FontSize]: '18px',
      })).toEqual({})
    })
  })

  it('can still read a leftover flow theme name without writing it as the shared source', () => {
    expect(diffFlowFormat(new CustomHtmlOptions(), undefined, 'blue')).toEqual({ themeName: 'blue' })
    expect(diffFlowFormat(new CustomHtmlOptions(), undefined, undefined)).toEqual({})
  })

  it('stores image brightness and dark text alpha when they differ from defaults', () => {
    expect(diffFlowFormat({ enableImageBrightness: false })).toEqual({ enableImageBrightness: false })
    expect(diffFlowFormat(new CustomHtmlOptions(), undefined, undefined, 0.5)).toEqual({
      contentTextColorAlpha: 0.5,
    })
    expect(diffFlowFormat(new CustomHtmlOptions(), undefined, undefined, 0.76)).toEqual({})
  })

  it('does not persist writing mode or text direction on the shared flowformat', () => {
    expect(
      diffFlowFormat({
        writingMode: 'vertical-rl',
        direction: 'rtl',
        flipMode: 'page',
      }),
    ).toEqual({ flipMode: 'page' })
  })

  describe('when the host uses the mobile contentsShadowMargin default', () => {
    afterEach(() => {
      initializeCustomHtmlOptionDefaults('desktop')
    })

    it('defaults to 16 and omits it from persisted flowformat', () => {
      initializeCustomHtmlOptionDefaults('mobile')
      expect(getDefaultContentsShadowMargin()).toBe(16)
      expect(new CustomHtmlOptions().contentsShadowMargin).toBe(16)
      expect(diffFlowFormat(new CustomHtmlOptions())).toEqual({})
      expect(diffFlowFormat({ contentsShadowMargin: 16 })).toEqual({})
      expect(diffFlowFormat({ contentsShadowMargin: 20 })).toEqual({ contentsShadowMargin: 20 })
      expect(applyFlowFormat().htmlOptions.contentsShadowMargin).toBe(16)
    })

    it('defaults flipMode to page and omits it from persisted flowformat', () => {
      initializeCustomHtmlOptionDefaults('mobile')
      expect(new CustomHtmlOptions().flipMode).toBe('page')
      expect(applyFlowFormat().htmlOptions.flipMode).toBe('page')
      expect(diffFlowFormat({ flipMode: 'page' })).toEqual({})
      expect(diffFlowFormat({ flipMode: 'scroll' })).toEqual({ flipMode: 'scroll' })
    })

    it('defaults line height to 1.8em and paragraph spacing to 1em without persisting them', () => {
      initializeCustomHtmlOptionDefaults('mobile')
      const defaults = ContentCssVariables.getDefaultVariables()
      expect(defaults.get(ContentCssVariables.TextLineHeight)).toBe('1.8em')
      expect(defaults.get(ContentCssVariables.ParagraphMarginTop)).toBe('1em')
      expect(defaults.get(ContentCssVariables.ParagraphMarginBottom)).toBe('1em')
      expect(pickFlowFormatStyles({
        [ContentCssVariables.TextLineHeight]: '1.8em',
        [ContentCssVariables.ParagraphMarginTop]: '1em',
        [ContentCssVariables.ParagraphMarginBottom]: '1em',
      })).toBeUndefined()
      expect(pickFlowFormatStyles({
        [ContentCssVariables.TextLineHeight]: '1.65em',
        [ContentCssVariables.ParagraphMarginTop]: '0.5em',
        [ContentCssVariables.ParagraphMarginBottom]: '0.5em',
      })).toEqual({
        [ContentCssVariables.TextLineHeight]: '1.65em',
        [ContentCssVariables.ParagraphMarginTop]: '0.5em',
        [ContentCssVariables.ParagraphMarginBottom]: '0.5em',
      })
    })

    it('treats mobileAndroid and mobileIOS as mobile defaults', () => {
      initializeCustomHtmlOptionDefaults('mobileAndroid')
      expect(getDefaultContentsShadowMargin()).toBe(16)
      expect(ContentCssVariables.getDefaultVariables().get(ContentCssVariables.TextLineHeight)).toBe('1.8em')
      expect(ContentCssVariables.getDefaultVariables().get(ContentCssVariables.ParagraphMarginBottom)).toBe('1em')
      initializeCustomHtmlOptionDefaults('mobileIOS')
      expect(getDefaultContentsShadowMargin()).toBe(16)
      expect(ContentCssVariables.getDefaultVariables().get(ContentCssVariables.TextLineHeight)).toBe('1.8em')
      initializeCustomHtmlOptionDefaults('ipad')
      expect(getDefaultContentsShadowMargin()).toBe(20)
      expect(ContentCssVariables.getDefaultVariables().get(ContentCssVariables.TextLineHeight)).toBe('1.65em')
      expect(ContentCssVariables.getDefaultVariables().get(ContentCssVariables.ParagraphMarginTop)).toBe('0.5em')
      expect(ContentCssVariables.getDefaultVariables().get(ContentCssVariables.ParagraphMarginBottom)).toBe('0.5em')
    })
  })

  it('keeps the desktop contentsShadowMargin default at 20', () => {
    initializeCustomHtmlOptionDefaults('desktop')
    expect(getDefaultContentsShadowMargin()).toBe(20)
    expect(new CustomHtmlOptions().contentsShadowMargin).toBe(20)
    expect(new CustomHtmlOptions().flipMode).toBe('scroll')
    expect(ContentCssVariables.getDefaultVariables().get(ContentCssVariables.TextLineHeight)).toBe('1.65em')
    expect(ContentCssVariables.getDefaultVariables().get(ContentCssVariables.ParagraphMarginBottom)).toBe('0.5em')
    expect(diffFlowFormat(new CustomHtmlOptions())).toEqual({})
    expect(diffFlowFormat({ contentsShadowMargin: 5 })).toEqual({ contentsShadowMargin: 5 })
  })
})

describe('diffBookFlowFormat', () => {
  it('stores only non-default writing mode and explicit text direction', () => {
    expect(diffBookFlowFormat({ writingMode: 'vertical-rl', direction: 'rtl' })).toEqual({
      writingMode: 'vertical-rl',
      direction: 'rtl',
    })
    expect(diffBookFlowFormat({ writingMode: 'horizontal-tb' })).toEqual({})
    expect(diffBookFlowFormat({ direction: 'ltr' })).toEqual({ direction: 'ltr' })
  })
})

describe('applyBookFlowFormat', () => {
  it('overlays the current book layout and resets leftover values from the previous book', () => {
    const htmlOptions = new CustomHtmlOptions()
    htmlOptions.writingMode = 'vertical-lr'
    htmlOptions.direction = 'rtl'

    applyBookFlowFormat(htmlOptions)
    expect(htmlOptions.writingMode).toBe('horizontal-tb')
    expect(htmlOptions.direction).toBeUndefined()

    applyBookFlowFormat(htmlOptions, { writingMode: 'vertical-rl', direction: 'ltr' })
    expect(htmlOptions.writingMode).toBe('vertical-rl')
    expect(htmlOptions.direction).toBe('ltr')
  })
})

describe('applyFlowFormat', () => {
  it('does not assign styles onto CustomHtmlOptions', () => {
    const { htmlOptions, styles } = applyFlowFormat({
      flipMode: 'page',
      styles: { [ContentCssVariables.FontSize]: '22px' },
    })
    expect(htmlOptions.flipMode).toBe('page')
    expect(htmlOptions.enableViewHtmlImages).toBe(true)
    expect(Object.prototype.hasOwnProperty.call(htmlOptions, 'styles')).toBe(false)
    expect(styles).toEqual({ [ContentCssVariables.FontSize]: '22px' })
  })

  it('ignores leftover writing mode and text direction on the shared flowformat', () => {
    const { htmlOptions } = applyFlowFormat({
      flipMode: 'page',
      writingMode: 'vertical-rl',
      direction: 'rtl',
    } as Parameters<typeof applyFlowFormat>[0])
    expect(htmlOptions.flipMode).toBe('page')
    expect(htmlOptions.writingMode).toBe('horizontal-tb')
    expect(htmlOptions.direction).toBeUndefined()
  })
})

describe('diffPdfFormat', () => {
  it('stores only changed pdf fields and never keeps rotation', () => {
    const record = diffPdfFormat({
      enableViewPdfImages: false,
      removeHorizonalMargin: true,
      scrollMode: 'horizontal',
      spreadMode: 'double',
    })
    expect(record).toEqual({
      enableViewPdfImages: false,
      removeHorizonalMargin: true,
      scrollMode: 'horizontal',
      spreadMode: 'double',
    })
    expect('rotation' in record).toBe(false)
  })

  it('omits default pdf layout values', () => {
    expect(
      diffPdfFormat({
        enableViewPdfImages: true,
        enableViewWholePagePdfImages: false,
        enablePdfThemeColorRemap: true,
        removeHorizonalMargin: false,
        scrollMode: 'vertical',
        spreadMode: 'single',
      }),
    ).toEqual({})
  })

  it('stores pdf theme color remap when turned off', () => {
    expect(diffPdfFormat({ enablePdfThemeColorRemap: false })).toEqual({
      enablePdfThemeColorRemap: false,
    })
    expect(applyPdfFormat({ enablePdfThemeColorRemap: false }).enablePdfThemeColorRemap).toBe(false)
    expect(applyPdfFormat().enablePdfThemeColorRemap).toBe(true)
  })

  it('stores full-page pdf image preview when enabled', () => {
    expect(diffPdfFormat({ enableViewWholePagePdfImages: true })).toEqual({
      enableViewWholePagePdfImages: true,
    })
  })

  it('can still read a leftover pdf theme name without writing it as the shared source', () => {
    expect(diffPdfFormat({ themeName: 'dark' })).toEqual({ themeName: 'dark' })
    expect(diffPdfFormat({ themeName: 'default' })).toEqual({})
  })

  it('stores a non-default pdf text brightness', () => {
    expect(diffPdfFormat({ contentTextColorAlpha: 0.4 })).toEqual({ contentTextColorAlpha: 0.4 })
    expect(diffPdfFormat({ contentTextColorAlpha: 0.76 })).toEqual({})
  })
})

describe('applyPdfFormat', () => {
  it('overlays stored pdf fields onto defaults', () => {
    const options = applyPdfFormat({
      scrollMode: 'horizontal',
      enableViewPdfImages: false,
      enableViewWholePagePdfImages: true,
    })
    expect(options.scrollMode).toBe('horizontal')
    expect(options.enableViewPdfImages).toBe(false)
    expect(options.enableViewWholePagePdfImages).toBe(true)
    expect(options.spreadMode).toBeUndefined()
    expect(options.removeHorizonalMargin).toBe(false)
  })
})

describe('format stores', () => {
  it('saves sanitized flowformat diffs and deletes empty records', async () => {
    const storage = new MemoryStorage()
    const store = new FlowFormatStore(storage)
    await store.saveFlowFormat({
      flipMode: 'page',
      styles: {
        [ContentCssVariables.FontSize]: '22px',
        [ContentCssVariables.FontFamily]: 'Georgia',
      },
    })
    expect(await store.getFlowFormat()).toEqual({
      flipMode: 'page',
      styles: { [ContentCssVariables.FontSize]: '22px' },
    })
    expect(await storage.get(FORMAT_SETTINGS_TABLE, FLOW_FORMAT_KEY)).toEqual({
      flipMode: 'page',
      styles: { [ContentCssVariables.FontSize]: '22px' },
    })

    await store.saveFlowFormat({ flipMode: 'scroll', styles: { [ContentCssVariables.FontSize]: '20px' } })
    expect(await store.getFlowFormat()).toBeUndefined()
    expect(await storage.get(FORMAT_SETTINGS_TABLE, FLOW_FORMAT_KEY)).toBeUndefined()
  })

  it('can still load a leftover flow theme name from storage', async () => {
    const storage = new MemoryStorage()
    await storage.set(FORMAT_SETTINGS_TABLE, FLOW_FORMAT_KEY, { themeName: 'green' })
    const store = new FlowFormatStore(storage)
    expect(await store.getFlowFormat()).toEqual({ themeName: 'green' })
  })

  it('persists flow text brightness without other format diffs', async () => {
    const storage = new MemoryStorage()
    const store = new FlowFormatStore(storage)
    await store.saveFlowFormat({ contentTextColorAlpha: 0.4 })
    expect(await store.getFlowFormat()).toEqual({ contentTextColorAlpha: 0.4 })

    await store.saveFlowFormat({ contentTextColorAlpha: 0.76 })
    expect(await store.getFlowFormat()).toBeUndefined()
  })

  it('saves writing mode and text direction per simpleId and leaves flowformat untouched', async () => {
    const storage = new MemoryStorage()
    const store = new FlowFormatStore(storage)
    await store.saveFlowFormat({ flipMode: 'page' })
    await store.saveBookFlowFormat('book-a', { writingMode: 'vertical-rl', direction: 'rtl' })
    await store.saveBookFlowFormat('book-b', { writingMode: 'vertical-lr' })

    expect(await store.getFlowFormat()).toEqual({ flipMode: 'page' })
    expect(await store.getBookFlowFormat('book-a')).toEqual({
      writingMode: 'vertical-rl',
      direction: 'rtl',
    })
    expect(await store.getBookFlowFormat('book-b')).toEqual({ writingMode: 'vertical-lr' })
    expect(await storage.get(RESOURCE_SETTINGS_TABLE, 'book-a')).toEqual({
      simpleId: 'book-a',
      flow: {
        writingMode: 'vertical-rl',
        direction: 'rtl',
      },
    })
    expect(await storage.get(FORMAT_SETTINGS_TABLE, 'book:book-a')).toBeUndefined()

    await store.saveBookFlowFormat('book-a', { writingMode: 'horizontal-tb' })
    expect(await store.getBookFlowFormat('book-a')).toBeUndefined()
    expect(await storage.get(RESOURCE_SETTINGS_TABLE, 'book-a')).toBeUndefined()
    expect(await store.getBookFlowFormat('book-b')).toEqual({ writingMode: 'vertical-lr' })
    expect(await store.getFlowFormat()).toEqual({ flipMode: 'page' })

    await store.deleteBookFlowFormat('book-b')
    expect(await store.getBookFlowFormat('book-b')).toBeUndefined()
  })

  it('saves pdf diffs without rotation and deletes empty records', async () => {
    const storage = new MemoryStorage()
    const store = new PdfFormatStore(storage)
    await store.savePdf({
      scrollMode: 'horizontal',
      spreadMode: 'double',
      enableViewPdfImages: true,
      enableViewWholePagePdfImages: true,
    })
    expect(await store.getPdf()).toEqual({
      scrollMode: 'horizontal',
      spreadMode: 'double',
      enableViewWholePagePdfImages: true,
    })
    expect(await storage.get(FORMAT_SETTINGS_TABLE, PDF_FORMAT_KEY)).toEqual({
      scrollMode: 'horizontal',
      spreadMode: 'double',
      enableViewWholePagePdfImages: true,
    })

    await store.savePdf({
      scrollMode: 'vertical',
      spreadMode: 'single',
      enableViewPdfImages: true,
      enableViewWholePagePdfImages: false,
      removeHorizonalMargin: false,
    })
    expect(await store.getPdf()).toBeUndefined()
    expect(await storage.get(FORMAT_SETTINGS_TABLE, PDF_FORMAT_KEY)).toBeUndefined()
  })

  it('can still load a leftover pdf theme name from storage', async () => {
    const storage = new MemoryStorage()
    await storage.set(FORMAT_SETTINGS_TABLE, PDF_FORMAT_KEY, { themeName: 'dark' })
    const store = new PdfFormatStore(storage)
    expect(await store.getPdf()).toEqual({ themeName: 'dark' })
  })
})
