import { EventNames, type FontSource, type Reader } from '@foxycape/core/kernal'
import { asCustomHtmlOptions, getDefaultContentsShadowMargin } from '@/mediaTypes/html/CustomHtmlOptions'
import { ContentCssVariables } from '@/mediaTypes/html'
import { hasFontProvider } from '@/mediaTypes/html/font/fontProviderChecker'
import { getHostContext, hasHostContext } from '@/hostContext'
import { computed, nextTick, onBeforeUnmount, ref, toValue, watch, type MaybeRefOrGetter } from 'vue'
import { useLocale } from '@/i18n'
import { isHtmlRenderer } from '@/mediaTypes/html/isHtmlRenderer'

export const DEFAULT_PAGE_MARGIN = getDefaultContentsShadowMargin()

const FONT_SIZE_MIN = 12
const FONT_SIZE_MAX = 36
const PAGE_MARGIN_MIN = 0
const PAGE_MARGIN_MAX = 36

const clampRange = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

export const parseNumeric = (value: string | undefined, fallback: number) => {
  const parsed = parseFloat(value ?? '')
  return Number.isFinite(parsed) ? parsed : fallback
}

export const useHtmlTypographySettings = (readerSource: MaybeRefOrGetter<Reader | null>) => {
  const { t } = useLocale()

  const fontSize = ref(18)
  const fontFamily = ref('default')
  const fontFamilyTitle = ref('')
  const fontFamilySource = ref<FontSource>('default')
  const fontPickerOpen = ref(false)
  const isFontFamilyHighlight = ref(false)
  const lineHeight = ref(1.65)
  const paragraphHeight = ref(0.5)
  const textAlign = ref('start')
  const enableTextIndent = ref(true)
  const pageMargin = ref(getDefaultContentsShadowMargin())

  let fontSizeTimer: ReturnType<typeof setTimeout> | undefined
  let lineHeightTimer: ReturnType<typeof setTimeout> | undefined
  let paragraphTimer: ReturnType<typeof setTimeout> | undefined
  let pageMarginTimer: ReturnType<typeof setTimeout> | undefined
  let unbind: (() => void) | undefined

  const getReader = () => toValue(readerSource)

  const getHtmlRenderer = () => {
    const renderer = getReader()?.getRenderer()
    return isHtmlRenderer(renderer) ? renderer : undefined
  }

  const getFontProvider = () => {
    const renderer = getHtmlRenderer()
    return hasFontProvider(renderer) ? renderer.fontProvider : undefined
  }

  const pickerFontProvider = computed(() => getFontProvider())

  const applyStyles = async (vars: Record<string, string>) => {
    const renderer = getHtmlRenderer()
    const reader = getReader()
    if (!renderer || !reader) {
      return
    }
    await renderer.styleProvider.changeStyles(new Map(Object.entries(vars)))
    reader.events.emit(EventNames.OptionsChange, 'styles')
  }

  const applyStyle = async (name: string, value: string) => {
    await applyStyles({ [name]: value })
  }

  const delay = (timer: ReturnType<typeof setTimeout> | undefined, run: () => void) => {
    if (timer) {
      clearTimeout(timer)
    }
    return setTimeout(run, 120)
  }

  const syncFonts = async () => {
    const renderer = getHtmlRenderer()
    const fontProvider = getFontProvider()
    if (!renderer || !fontProvider) {
      fontFamily.value = 'default'
      fontFamilyTitle.value = t('reader.resetToDefault', 'Default')
      fontFamilySource.value = 'default'
      return
    }
    const htmlOptions = asCustomHtmlOptions(renderer.htmlOptions)
    const loader = hasHostContext() ? getHostContext().fontLoader : undefined
    if (htmlOptions.enableLocalFonts && loader?.supportLocalFonts) {
      const success = await loader.loadLocalFonts(false)
      if (!success) {
        htmlOptions.enableLocalFonts = false
      }
    }
    const current = await fontProvider.getCurrentFont()
    fontFamily.value = current.name
    fontFamilyTitle.value = current.title
    fontFamilySource.value = current.source ?? (current.isDefault ? 'default' : current.isSystemFont ? 'system' : 'default')
  }

  const syncFromRenderer = () => {
    const renderer = getHtmlRenderer()
    if (!renderer) {
      return
    }
    const styles = renderer.styleProvider
    const storedFontSize = parseNumeric(styles.getVariableValue(ContentCssVariables.FontSize), 18)
    const nextFontSize = clampRange(storedFontSize, FONT_SIZE_MIN, FONT_SIZE_MAX)
    fontSize.value = nextFontSize
    if (nextFontSize !== storedFontSize) {
      fontSizeTimer = delay(fontSizeTimer, () => {
        if (fontSize.value !== nextFontSize) {
          return
        }
        void applyStyle(ContentCssVariables.FontSize, `${nextFontSize}px`)
      })
    }
    lineHeight.value = parseNumeric(styles.getVariableValue(ContentCssVariables.TextLineHeight), 1.65)
    paragraphHeight.value = parseNumeric(styles.getVariableValue(ContentCssVariables.ParagraphMarginBottom), 0.5)
    textAlign.value = styles.getVariableValue(ContentCssVariables.TextAlign) || 'start'
    enableTextIndent.value = parseNumeric(styles.getVariableValue(ContentCssVariables.TextIndent), 2) > 0
    const storedPageMargin = renderer.htmlOptions.contentsShadowMargin ?? getDefaultContentsShadowMargin()
    const nextPageMargin = clampRange(storedPageMargin, PAGE_MARGIN_MIN, PAGE_MARGIN_MAX)
    pageMargin.value = nextPageMargin
    if (nextPageMargin !== storedPageMargin) {
      pageMarginTimer = delay(pageMarginTimer, () => {
        if (pageMargin.value !== nextPageMargin) {
          return
        }
        const currentRenderer = getHtmlRenderer()
        const reader = getReader()
        if (!currentRenderer || !reader) {
          return
        }
        currentRenderer.htmlOptions.contentsShadowMargin = nextPageMargin
        reader.events.emit(EventNames.OptionsChange, 'contentsShadowMargin')
      })
    }
    void syncFonts()
  }

  const onFontSize = (value: number) => {
    const next = clampRange(value, FONT_SIZE_MIN, FONT_SIZE_MAX)
    fontSize.value = next
    fontSizeTimer = delay(fontSizeTimer, () => {
      void applyStyle(ContentCssVariables.FontSize, `${next}px`)
    })
  }

  const onLineHeight = (value: number) => {
    lineHeight.value = value
    lineHeightTimer = delay(lineHeightTimer, () => {
      void applyStyle(ContentCssVariables.TextLineHeight, `${value}em`)
    })
  }

  const onPageMargin = (value: number) => {
    const next = clampRange(value, PAGE_MARGIN_MIN, PAGE_MARGIN_MAX)
    pageMargin.value = next
    pageMarginTimer = delay(pageMarginTimer, () => {
      const renderer = getHtmlRenderer()
      const reader = getReader()
      if (!renderer || !reader) {
        return
      }
      renderer.htmlOptions.contentsShadowMargin = next
      reader.events.emit(EventNames.OptionsChange, 'contentsShadowMargin')
    })
  }

  const onParagraphHeight = (value: number) => {
    paragraphHeight.value = value
    paragraphTimer = delay(paragraphTimer, () => {
      void applyStyles({
        [ContentCssVariables.ParagraphMarginTop]: `${value}em`,
        [ContentCssVariables.ParagraphMarginBottom]: `${value}em`,
      })
    })
  }

  const onTextAlign = (value: string) => {
    textAlign.value = value
    void applyStyle(ContentCssVariables.TextAlign, value)
  }

  const onTextIndent = (value: boolean) => {
    enableTextIndent.value = value
    void applyStyle(ContentCssVariables.TextIndent, value ? '2em' : '0')
  }

  const highlightFontFamilySelect = async () => {
    isFontFamilyHighlight.value = false
    await nextTick()
    isFontFamilyHighlight.value = true
  }

  const onFontFamilyChanged = async () => {
    await syncFonts()
    await highlightFontFamilySelect()
  }

  const openFontPicker = () => {
    if (!getFontProvider()) {
      return
    }
    fontPickerOpen.value = true
  }

  const closeFontPicker = () => {
    fontPickerOpen.value = false
  }

  const clearFontFamilyHighlight = () => {
    isFontFamilyHighlight.value = false
  }

  const defaultFontSize = computed(() =>
    parseNumeric(getHtmlRenderer()?.styleProvider.getDefaultVariableValue(ContentCssVariables.FontSize), 18),
  )
  const defaultLineHeight = computed(() =>
    parseNumeric(
      getHtmlRenderer()?.styleProvider.getDefaultVariableValue(ContentCssVariables.TextLineHeight),
      1.65,
    ),
  )
  const defaultPageMargin = getDefaultContentsShadowMargin()
  const defaultParagraphHeight = computed(() =>
    parseNumeric(
      getHtmlRenderer()?.styleProvider.getDefaultVariableValue(ContentCssVariables.ParagraphMarginBottom),
      0.5,
    ),
  )
  const resetToDefaultLabel = computed(() => t('reader.resetToDefault', 'Default'))

  const bindReader = (reader: Reader | null) => {
    unbind?.()
    unbind = undefined
    if (!reader?.events) {
      return
    }
    const onLayout = () => {
      syncFromRenderer()
    }
    const onFontChanged = () => {
      void syncFonts()
    }
    reader.events.on(EventNames.LayoutChange, onLayout)
    reader.events.on(EventNames.RendererLoad, onLayout)
    reader.events.on(EventNames.FontChange, onFontChanged)
    unbind = () => {
      reader.events.off(EventNames.LayoutChange, onLayout)
      reader.events.off(EventNames.RendererLoad, onLayout)
      reader.events.off(EventNames.FontChange, onFontChanged)
    }
  }

  watch(
    () => getReader(),
    (reader) => {
      bindReader(reader)
      syncFromRenderer()
    },
    { immediate: true },
  )

  onBeforeUnmount(() => {
    unbind?.()
    if (fontSizeTimer) {
      clearTimeout(fontSizeTimer)
    }
    if (lineHeightTimer) {
      clearTimeout(lineHeightTimer)
    }
    if (pageMarginTimer) {
      clearTimeout(pageMarginTimer)
    }
    if (paragraphTimer) {
      clearTimeout(paragraphTimer)
    }
  })

  return {
    fontSize,
    fontFamily,
    fontFamilyTitle,
    fontFamilySource,
    fontPickerOpen,
    isFontFamilyHighlight,
    lineHeight,
    paragraphHeight,
    textAlign,
    enableTextIndent,
    pageMargin,
    pickerFontProvider,
    defaultFontSize,
    defaultLineHeight,
    defaultParagraphHeight,
    defaultPageMargin,
    resetToDefaultLabel,
    onFontSize,
    onLineHeight,
    onParagraphHeight,
    onTextAlign,
    onPageMargin,
    onTextIndent,
    openFontPicker,
    closeFontPicker,
    onFontFamilyChanged,
    clearFontFamilyHighlight,
  }
}
