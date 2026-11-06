<script setup lang="ts">
import type { Font } from '@foxycape/core/kernal'
import { Check, ChevronDown, ChevronLeft, ChevronRight, Ellipsis, LoaderCircle, Maximize2, Minimize2, Share2, Type,PencilSparkles  } from '@lucide/vue'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import QRCode from 'qrcode'
import { Button } from '@/components/ui/button'
import { AppModal } from '@/components/ui/overlay'
import AppOverlay from '@/components/ui/overlay/AppOverlay.vue'
import FontFamilyPicker from '@/components/reader-chrome/settings/FontFamilyPicker.vue'
import SettingSwitch from '@/components/reader-chrome/settings/SettingSwitch.vue'
import { useHistoryLayer } from '@/composables'
import { getHostContext, hasHostContext } from '@/hostContext'
import { activateFont } from '@/services/font/fontActivator.ts'
import { useLocale } from '@/i18n'
import { copyExportedImage } from '@/image/saveImage'
import { useWorkspaceStore } from '@/stores'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import { currentUser } from '@/user/userQueries'
import { captureShareCard, type ShareImageOutcome } from './exportShareCard'
import type { ShareCommentRequest } from './generateShareComment'
import {
  fallbackShareFont,
  loadShareCardPrefs,
  loadShareIntroSeen,
  markShareIntroSeen,
  rememberShareFont,
  saveShareCardPrefs,
} from './shareCardPrefs'
import { buildShareQrUrl } from './shareQrUrl'
import ShareCard from './ShareCard.vue'
import type { ShareCardTheme, ShareFontChoice, ShareResultKind } from './types'

const props = defineProps<{
  open: boolean
  sourceText: string
  bookTitle?: string
  resultKind?: ShareResultKind | null
  resultText?: string
  initialFont?: ShareFontChoice
  generateComment?: (input: ShareCommentRequest) => Promise<string>
}>()

const emit = defineEmits<{
  close: []
  openModelSettings: []
  openLanguageSettings: []
  notify: [payload: { level: 'success' | 'error'; message: string }]
}>()

const { t } = useLocale()
const workspace = useWorkspaceStore()
const settingsCovering = computed(
  () => workspace.showAiModelSettings || workspace.showAiLanguageSettings,
)
const overlayOpen = computed(() => props.open && !settingsCovering.value)

type Panel = 'none' | 'fonts' | 'fontPicker' | 'comment' | 'more'

const panel = ref<Panel>('none')
const showToolbar = ref(false)
const showIntro = ref(false)
let introChecked = false
let introAlive = true
const theme = ref<ShareCardTheme>('light')
const showQr = ref(true)
const comment = ref('')
const commentDraft = ref('')
const commentExpanded = ref(false)
const aiMenuOpen = ref(false)
const recentFonts = ref<ShareFontChoice[]>([])
const selectedFont = ref<ShareFontChoice>(fallbackShareFont())
const qrDataUrl = ref('')
const SHARE_IMAGE_NAME = 'keepcape.png'
const isExporting = ref(false)
const readyBlob = ref<Blob | null>(null)
let captureToken = 0
const isGenerating = ref(false)
const frameWidth = ref(320)
const cardHeight = ref(1440)
const frameEl = ref<HTMLElement | null>(null)
const previewHostEl = ref<HTMLElement | null>(null)
const exportHostEl = ref<HTMLElement | null>(null)
let commentAbort: AbortController | undefined
let measureObserver: ResizeObserver | undefined
let prefsReady = false

const canPickFonts = computed(() => hasHostContext())

const fontsOpen = computed(() => panel.value === 'fonts' || panel.value === 'fontPicker')
const fontPickerOpen = computed(() => panel.value === 'fontPicker')
const commentOpen = computed(() => panel.value === 'comment')
const moreOpen = computed(() => panel.value === 'more')

const scale = computed(() => Math.min(1, frameWidth.value / 1080))
const previewStyle = computed(() => ({
  width: '1080px',
  transform: `scale(${scale.value})`,
  transformOrigin: 'top left',
}))
const frameStyle = computed(() => ({
  height: `${Math.max(1, Math.ceil(cardHeight.value * scale.value))}px`,
}))

const cardProps = computed(() => ({
  sourceText: props.sourceText,
  bookTitle: props.bookTitle,
  resultKind: props.resultKind,
  resultText: props.resultText,
  comment: comment.value,
  theme: theme.value,
  showQr: showQr.value,
  qrDataUrl: qrDataUrl.value,
  fontFamily: selectedFont.value.family,
}))

const editorOpen = ref(false)
useHistoryLayer(editorOpen, () => emit('close'))
watch(
  () => props.open,
  (open) => {
    editorOpen.value = open
  },
)
useHistoryLayer(fontsOpen, () => {
  panel.value = 'none'
})
useHistoryLayer(fontPickerOpen, () => {
  if (panel.value === 'fontPicker') {
    panel.value = 'fonts'
  }
})
useHistoryLayer(commentOpen, () => {
  commentExpanded.value = false
  panel.value = 'none'
})
useHistoryLayer(commentExpanded, () => {
  commentExpanded.value = false
})
useHistoryLayer(aiMenuOpen, () => {
  aiMenuOpen.value = false
})
useHistoryLayer(moreOpen, () => {
  panel.value = 'none'
})

const measure = () => {
  if (frameEl.value) {
    frameWidth.value = frameEl.value.clientWidth
  }
  const card = previewHostEl.value?.querySelector('.share-card')
  if (card instanceof HTMLElement && card.scrollHeight > 0) {
    cardHeight.value = card.scrollHeight
  }
}

const toChoice = (font: { name: string; title?: string; family: string }): ShareFontChoice => ({
  name: font.name,
  title: font.title?.trim() || font.name,
  family: font.family,
})

const activateChoice = async (choice: ShareFontChoice, font?: Font) => {
  if (!hasHostContext()) {
    return
  }
  const resolved = font ?? (await getHostContext().fontLoader.getFont(choice.name))
  await activateFont(document, resolved)
}

const persist = async () => {
  if (!prefsReady) {
    return
  }
  try {
    await saveShareCardPrefs({
      theme: theme.value,
      showQr: showQr.value,
      fontName: selectedFont.value.name,
      recentFonts: recentFonts.value,
    })
  } catch {
    // Sharing still works when preference storage is unavailable.
  }
}

const applyFont = async (choice: ShareFontChoice, font?: Font) => {
  selectedFont.value = choice
  recentFonts.value = rememberShareFont(recentFonts.value, choice)
  await activateChoice(choice, font)
  await persist()
  await nextTick()
  measure()
  await refreshShareImage()
}

const refreshQr = async () => {
  qrDataUrl.value = await QRCode.toDataURL(buildShareQrUrl(currentUser.value?.msid), {
    margin: 1,
    width: 280,
    color: { dark: '#1c1917', light: '#00000000' },
  })
}

const loadFonts = async () => {
  const stored = await loadShareCardPrefs()
  theme.value = stored.theme
  showQr.value = stored.showQr
  let fonts = stored.recentFonts
  if (fonts.length === 0) {
    if (props.initialFont) {
      fonts = [props.initialFont]
    } else {
      const fallback = fallbackShareFont()
      fallback.title = t('reader.resetToDefault', 'Default')
      fonts = [fallback]
    }
  }
  const selected = fonts.find((font) => font.name === stored.fontName) ?? fonts[0]
  recentFonts.value = rememberShareFont(fonts, selected)
  selectedFont.value = selected
  if (hasHostContext()) {
    await Promise.all(
      recentFonts.value.map(async (font) => {
        try {
          await activateChoice(font)
        } catch {
          // a missing font still leaves the family name as a fallback
        }
      }),
    )
  }
  prefsReady = true
  await persist()
  await refreshShareImage()
}

const onCardClick = () => {
  if (panel.value !== 'none' || showToolbar.value) {
    commentExpanded.value = false
    aiMenuOpen.value = false
    panel.value = 'none'
    showToolbar.value = false
    return
  }
  showToolbar.value = true
}

const closeEditor = () => {
  emit('close')
}

const acknowledgeIntro = () => {
  showIntro.value = false
  void markShareIntroSeen()
}

const openFonts = () => {
  panel.value = 'fonts'
}

const openFontPicker = () => {
  panel.value = 'fontPicker'
}

const closeFontPicker = () => {
  panel.value = 'fonts'
}

const onPickCatalogFont = async (font: Font) => {
  await applyFont(toChoice(font), font)
  panel.value = 'fonts'
}

const openComment = () => {
  commentDraft.value = comment.value
  panel.value = 'comment'
}

const confirmComment = () => {
  comment.value = commentDraft.value.trim()
  commentExpanded.value = false
  panel.value = 'none'
  showToolbar.value = false
}

const toggleCommentExpand = () => {
  commentExpanded.value = !commentExpanded.value
}

const openAiChoice = (choice: 'model' | 'language') => {
  aiMenuOpen.value = false
  if (choice === 'model') {
    emit('openModelSettings')
    return
  }
  emit('openLanguageSettings')
}

const openMore = () => {
  panel.value = 'more'
}

const closePanel = () => {
  if (panel.value === 'comment' && commentExpanded.value) {
    commentExpanded.value = false
    return
  }
  panel.value = 'none'
}

const onGenerateComment = async () => {
  if (!props.generateComment || isGenerating.value) {
    return
  }
  commentAbort?.abort()
  const abort = new AbortController()
  commentAbort = abort
  isGenerating.value = true
  try {
    commentDraft.value = await props.generateComment({
      sourceText: props.sourceText,
      bookTitle: props.bookTitle,
      resultKind: props.resultKind,
      resultText: props.resultText,
      signal: abort.signal,
    })
  } catch (error) {
    if (abort.signal.aborted) {
      return
    }
    if (isNoAiToken(error)) {
      return
    }
    emit('notify', { level: 'error', message: t('reader.shareCommentFailed', 'Could not write a comment') })
  } finally {
    if (commentAbort === abort) {
      isGenerating.value = false
    }
  }
}

const isNoAiToken = (error: unknown) =>
  !!error && typeof error === 'object' && (error as { code?: string }).code === 'no-ai-token'

const refreshShareImage = async () => {
  const token = ++captureToken
  readyBlob.value = null
  await nextTick()
  if (token !== captureToken) {
    return
  }
  const node = exportHostEl.value?.querySelector('.share-card')
  if (!(node instanceof HTMLElement)) {
    return
  }
  try {
    const blob = await captureShareCard(node)
    if (token !== captureToken) {
      return
    }
    const prepare = getHostContext().fileVisitor.prepareShare
    if (prepare) {
      try {
        await prepare(blob, SHARE_IMAGE_NAME)
      } catch {
        // The click can still copy or download this image.
      }
    }
    if (token !== captureToken) {
      return
    }
    readyBlob.value = blob
  } catch {
    // Leave the button disabled until a later capture succeeds.
  }
}

const copyReadyCard = (blob: Blob): Promise<ShareImageOutcome> =>
  copyExportedImage(blob).then(() => 'copied' as const)

const shareReadyCard = (blob: Blob): Promise<ShareImageOutcome> =>
  getHostContext()
    .fileVisitor.share(blob, SHARE_IMAGE_NAME)
    .then(() => 'shared' as const)
    .catch((error: unknown) => {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return 'cancelled' as const
      }
      return copyReadyCard(blob)
    })

const publishCard = (mode: 'share' | 'copy') => {
  const blob = readyBlob.value
  if (isExporting.value || !blob) {
    return
  }
  isExporting.value = true
  const task = mode === 'copy' ? copyReadyCard(blob) : shareReadyCard(blob)
  void task
    .then((outcome) => {
      if (outcome === 'copied') {
        emit('notify', { level: 'success', message: t('reader.shareCopied', 'Image copied') })
      }
    })
    .catch(() => {
      emit('notify', { level: 'error', message: t('reader.shareFailed', 'Could not share this card') })
    })
    .finally(() => {
      isExporting.value = false
    })
}

onMounted(() => {
  if (props.open) {
    editorOpen.value = true
  }
  void loadFonts()
  void refreshQr()
  measure()
  measureObserver = new ResizeObserver(() => measure())
  if (frameEl.value) {
    measureObserver.observe(frameEl.value)
  }
  const card = previewHostEl.value?.querySelector('.share-card')
  if (card) {
    measureObserver.observe(card)
  }
})

onBeforeUnmount(() => {
  introAlive = false
  commentAbort?.abort()
  measureObserver?.disconnect()
})

watch(
  () => currentUser.value?.msid,
  () => {
    void refreshQr()
  },
)

watch([theme, showQr], () => {
  void persist()
})

watch([comment, theme, showQr, selectedFont], async () => {
  await nextTick()
  measure()
})

watch(
  () => [
    props.sourceText,
    props.bookTitle,
    props.resultKind,
    props.resultText,
    comment.value,
    theme.value,
    showQr.value,
    qrDataUrl.value,
    selectedFont.value.family,
  ],
  () => {
    void refreshShareImage()
  },
)

watch(
  overlayOpen,
  (visible) => {
    if (!visible || introChecked) {
      return
    }
    introChecked = true
    void loadShareIntroSeen().then((seen) => {
      if (!introAlive || seen) {
        return
      }
      showIntro.value = true
    })
  },
  { immediate: true },
)

watch(overlayOpen, async (visible) => {
  if (!visible) {
    captureToken += 1
    readyBlob.value = null
    return
  }
  await nextTick()
  measure()
  void refreshShareImage()
  if (!measureObserver) {
    return
  }
  if (frameEl.value) {
    measureObserver.observe(frameEl.value)
  }
  const card = previewHostEl.value?.querySelector('.share-card')
  if (card) {
    measureObserver.observe(card)
  }
})
</script>

<template>
  <AppOverlay
    :open="overlayOpen"
    :padded="false"
    overlay-class="z-[80]"
    backdrop-class="bg-black/55"
    content-class="flex-col"
    :close-on-backdrop="false"
  >
    <div
      class="flex h-full min-h-0 w-full flex-col text-white"
      @pointerdown.stop
    >
      <div class="mx-auto flex w-full max-w-[768px] shrink-0 items-center justify-between px-3 pt-[calc(var(--safe-t)+1rem)] [-webkit-app-region:no-drag]">
        <button
          type="button"
          class="inline-flex size-9 items-center justify-center rounded-full text-white hover:bg-white/10"
          :aria-label="t('reader.back', 'Back')"
          @click="closeEditor"
        >
          <ChevronLeft class="size-5 rtl:-scale-x-100" />
        </button>
        <button
          type="button"
          class="rounded-full bg-white/20 px-3 py-1 text-sm font-normal text-white hover:bg-white/30 disabled:opacity-50"
          :disabled="isExporting || !readyBlob"
          @click="publishCard('copy')"
        >
          {{ t('reader.shareCopyImage', 'Copy image') }}
        </button>
      </div>

      <div
        class="flex min-h-0 flex-1 justify-center overflow-x-hidden overflow-y-auto px-4 py-3 [scrollbar-gutter:stable]"
        :class="THIN_SCROLLBAR_CLASS"
      >
        <div
          ref="frameEl"
          class="my-auto w-full max-w-[420px] shrink-0"
        >
          <div
            class="relative overflow-hidden"
            :style="frameStyle"
          >
            <div
              ref="previewHostEl"
              class="absolute top-0 left-0 cursor-pointer"
              :style="previewStyle"
              @click="onCardClick"
            >
              <ShareCard v-bind="cardProps" />
            </div>
          </div>
        </div>
      </div>

      <div class="shrink-0">
        <div
          v-if="panel === 'none'"
          class="relative mx-auto w-full max-w-[768px] px-3 pt-2 pb-4"
        >
          <div
            class="flex h-14 items-center justify-center"
            :inert="showToolbar"
          >
            <Button
              type="button"
              class="h-11 rounded-full px-6! min-w-[10rem]"
              :disabled="isExporting || !readyBlob"
              @click="publishCard('share')"
            >
              <LoaderCircle
                v-if="isExporting || !readyBlob"
                class="size-4 animate-spin"
              />
              <Share2
                v-else
                class="size-4"
              />
              {{ t('reader.share', 'Share') }}
            </Button>
          </div>
          <div
            class="absolute inset-x-3 bottom-0 pb-4 transition-transform duration-200 ease-out motion-reduce:transition-none"
            :class="showToolbar ? 'translate-y-0' : 'pointer-events-none translate-y-full'"
            :inert="!showToolbar"
          >
            <div class="flex items-center justify-around rounded-full bg-popover px-2 py-1.5 text-popover-foreground shadow-md">
              <button
                v-for="action in [
                  { id: 'share', label: t('reader.share', 'Share'), icon: 'share' },
                  { id: 'font', label: t('reader.shareFont', 'Font'), icon: 'font' },
                  { id: 'comment', label: t('reader.shareWriteComment', 'Write a note'), icon: 'comment' },
                  { id: 'more', label: t('reader.shareMore', 'More'), icon: 'more' },
                ]"
                :key="action.id"
                type="button"
                class="inline-flex size-11 items-center justify-center rounded-full text-popover-foreground hover:bg-accent disabled:opacity-50"
                :aria-label="action.label"
                :title="action.label"
                :disabled="action.id === 'share' && (isExporting || !readyBlob)"
                @click="action.id === 'share' ? publishCard('share') : action.id === 'font' ? openFonts() : action.id === 'comment' ? openComment() : openMore()"
              >
                <LoaderCircle
                  v-if="action.id === 'share' && (isExporting || !readyBlob)"
                  class="size-5 animate-spin"
                />
                <Share2
                  v-else-if="action.icon === 'share'"
                  class="size-5"
                />
                <Type
                  v-else-if="action.icon === 'font'"
                  class="size-5"
                />
                <PencilSparkles
                  v-else-if="action.icon === 'comment'"
                  class="size-5"
                />
                <Ellipsis
                  v-else
                  class="size-5"
                />
              </button>
            </div>
          </div>
        </div>

        <section
          v-else
          class="mx-auto flex w-full max-w-[768px] flex-col overflow-hidden bg-popover text-popover-foreground shadow-lg pb-4"
          :class="commentExpanded && panel === 'comment'
            ? 'fixed inset-y-0 left-1/2 z-20 h-dvh -translate-x-1/2 rounded-none p-safe'
            : 'max-h-[min(70vh,560px)] rounded-t-2xl'"
        >
          <div
            v-if="panel !== 'fontPicker'"
            class="flex h-12 shrink-0 items-center gap-1 px-2"
          >
            <button
              type="button"
              class="inline-flex size-9 items-center justify-center rounded-full text-muted-foreground hover:bg-accent"
              :aria-label="t('reader.back', 'Back')"
              @click="closePanel"
            >
              <ChevronLeft class="size-5 rtl:-scale-x-100" />
            </button>
            <button
              type="button"
              class="min-w-0 flex-1 truncate text-start text-sm font-medium"
              @click="closePanel"
            >
              {{
                panel === 'fonts'
                  ? t('reader.shareFont', 'Font')
                  : panel === 'comment'
                    ? t('reader.shareWriteComment', 'Write a note')
                    : t('reader.shareMore', 'More')
              }}
            </button>
            <button
              v-if="panel === 'comment'"
              type="button"
              class="inline-flex size-9 items-center justify-center rounded-full text-muted-foreground hover:bg-accent"
              :aria-label="commentExpanded ? t('reader.shareCollapseComment', 'Exit full screen') : t('reader.shareExpandComment', 'Full screen')"
              @click="toggleCommentExpand"
            >
              <Minimize2
                v-if="commentExpanded"
                class="size-4"
              />
              <Maximize2
                v-else
                class="size-4"
              />
            </button>
          </div>

          <div
            v-if="panel === 'fonts'"
            class="max-h-[min(48vh,420px)] overflow-auto"
            :class="THIN_SCROLLBAR_CLASS"
          >
            <button
              v-for="font in recentFonts"
              :key="font.name"
              type="button"
              class="flex w-full items-center gap-3 px-4 py-3 text-start hover:bg-accent"
              @click="applyFont(font)"
            >
              <span
                class="min-w-0 flex-1 truncate text-base"
                :style="{ fontFamily: font.family }"
              >{{ font.title }}</span>
              <Check
                v-if="font.name === selectedFont.name"
                class="size-4 shrink-0"
              />
            </button>
            <button
              v-if="canPickFonts"
              type="button"
              class="flex w-full items-center justify-between gap-3 px-4 py-3 text-start text-sm text-muted-foreground hover:bg-accent"
              @click="openFontPicker"
            >
              <span>{{ t('reader.shareMoreFonts', 'More fonts') }}</span>
              <ChevronRight class="size-4 shrink-0 rtl:-scale-x-100" />
            </button>
          </div>

          <div
            v-else-if="panel === 'fontPicker' && canPickFonts"
            class="max-h-[min(56vh,480px)] overflow-auto px-2 pb-3"
            :class="THIN_SCROLLBAR_CLASS"
          >
            <FontFamilyPicker
              pick-only
              :selected-name="selectedFont.name"
              @pick="onPickCatalogFont"
              @close="closeFontPicker"
            />
          </div>

          <div
            v-else-if="panel === 'comment'"
            class="flex min-h-0 flex-1 flex-col px-3 pb-3"
          >
            <textarea
              v-model="commentDraft"
              rows="2"
              class="w-full resize-none rounded-xl border bg-background px-3 py-2 text-sm leading-6"
              :class="commentExpanded ? 'min-h-0 flex-1' : ''"
              :placeholder="t('reader.shareCommentPlaceholder', 'Write how this passage feels')"
              :disabled="isGenerating"
            />
            <div v-if="generateComment" class="mt-3 flex items-center gap-2">
              <div class="flex overflow-hidden rounded-md bg-secondary text-secondary-foreground">
                <Button
                  type="button"
                  variant="secondary"
                  class="rounded-none shadow-none"
                  :disabled="isGenerating"
                  @click="onGenerateComment"
                >
                  <LoaderCircle
                    v-if="isGenerating"
                    class="size-4 animate-spin"
                  />
                  {{ t('reader.shareGenerateComment', 'Write with AI') }}
                </Button>
                <PopoverRoot v-model:open="aiMenuOpen">
                  <PopoverTrigger as-child>
                    <Button
                      type="button"
                      variant="secondary"
                      size="icon"
                      class="rounded-none border-s border-border shadow-none"
                      :aria-label="t('reader.shareAiOptions', 'AI options')"
                      :aria-expanded="aiMenuOpen"
                      :disabled="isGenerating"
                    >
                      <ChevronDown class="size-4" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverPortal>
                    <PopoverContent
                      align="start"
                      :side-offset="6"
                      class="z-[90] flex w-max min-w-40 flex-col gap-1 rounded-md border bg-popover px-2 py-2 text-popover-foreground shadow-md"
                      @pointerdown.stop
                    >
                      <button
                        type="button"
                        class="rounded px-2 py-1.5 text-start text-sm hover:bg-accent"
                        @click="openAiChoice('model')"
                      >
                        {{ t('reader.modelConfig', 'Model configuration') }}
                      </button>
                      <button
                        type="button"
                        class="rounded px-2 py-1.5 text-start text-sm hover:bg-accent"
                        @click="openAiChoice('language')"
                      >
                        {{ t('reader.replyLanguage', 'Reply language') }}
                      </button>
                    </PopoverContent>
                  </PopoverPortal>
                </PopoverRoot>
              </div>
              <div class="ms-auto flex items-center gap-2">
                <Button
                  type="button"
                  :disabled="isGenerating"
                  @click="confirmComment"
                >
                  {{ t('reader.shareCommentConfirm', 'Done') }}
                </Button>
              </div>
            </div>
          </div>

          <div
            v-else
            class="pb-2 flex flex-col gap-2"
          >
            <div class="flex items-center justify-between gap-3 px-4 py-3">
              <span class="text-sm">{{ t('reader.shareCardTheme', 'Card theme') }}</span>
              <div class="flex items-center gap-3">
                <button
                  type="button"
                  class="inline-flex size-7 items-center justify-center rounded-full border border-black/10"
                  :style="{ background: '#f3eee4' }"
                  :aria-label="t('reader.shareThemeLight', 'Light')"
                  :aria-pressed="theme === 'light'"
                  @click="theme = 'light'"
                >
                  <Check
                    v-if="theme === 'light'"
                    class="size-3.5 text-[#1c1917]"
                  />
                </button>
                <button
                  type="button"
                  class="inline-flex size-7 items-center justify-center rounded-full border border-white/20"
                  :style="{ background: '#161311' }"
                  :aria-label="t('reader.shareThemeDark', 'Dark')"
                  :aria-pressed="theme === 'dark'"
                  @click="theme = 'dark'"
                >
                  <Check
                    v-if="theme === 'dark'"
                    class="size-3.5 text-[#f6f1e8]"
                  />
                </button>
              </div>
            </div>
            <SettingSwitch
              v-model="showQr"
              :label="t('reader.shareShowQr', 'Show QR code')"
            />
          </div>
        </section>
      </div>

      <div
        ref="exportHostEl"
        class="pointer-events-none fixed top-0 -left-[12000px] w-[1080px]"
        aria-hidden="true"
      >
        <ShareCard v-bind="cardProps" />
      </div>
    </div>
  </AppOverlay>
  <AppModal
    :open="showIntro && overlayOpen"
    overlay-class="z-[100]"
    overlay-id="share-card-intro"
    panel-class="w-[min(320px,100%)]"
    :close-on-backdrop="false"
  >
    <p class="text-sm leading-6">
      {{ t('reader.shareIntro', 'Tap the card to change the font, write a note, or adjust the theme and QR code.') }}
    </p>
    <Button
      type="button"
      class="mt-4 h-11 w-full"
      @click="acknowledgeIntro"
    >
      {{ t('reader.shareIntroGotIt', 'Got it') }}
    </Button>
  </AppModal>
</template>
