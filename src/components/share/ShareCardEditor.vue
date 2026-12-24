<script setup lang="ts">
import type { Font } from '@foxycape/core/kernal'
import { ChevronLeft } from '@lucide/vue'
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import QRCode from 'qrcode'
import AppOverlay from '@/components/ui/overlay/AppOverlay.vue'
import { useHistoryLayer } from '@/composables'
import { useWindowDrag } from '@/window/windowDrag'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useCurrentUser } from '@/components/user/useCurrentUser'
import { createGoogleFont } from '@/services/font/googleFonts'
import { useLocale } from '@/i18n'
import { useWorkspaceStore } from '@/stores'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import { captureShareCard, SHARE_CARD_EXPORT_WIDTH, type ShareImageOutcome } from '@/services/share/card/exportShareCard'
import type { ShareCommentRequest } from '@/services/share/card/generateShareComment'
import {
  fallbackShareFont,
  loadShareCardPrefs,
  rememberShareFont,
  saveShareCardPrefs,
} from '@/services/share/card/shareCardPrefs'
import { buildShareQrUrl } from '@/services/share/card/shareQrUrl'
import ShareCard from './ShareCard.vue'
import ShareCardDock from './ShareCardDock.vue'
import ShareCardPreview from './ShareCardPreview.vue'
import type { ShareCardTheme, ShareFontChoice, ShareResultKind } from '@/services/share/card/types'

const props = defineProps<{
  open: boolean
  sourceText: string
  bookTitle?: string
  resultKind?: ShareResultKind | null
  resultText?: string
  initialComment?: string
  imageUrl?: string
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
const currentUser = useCurrentUser(() =>
  hasHostContext() ? getHostContext().services.userSession : undefined,
)
const { noDragAttrs } = useWindowDrag()
const workspace = useWorkspaceStore()
const settingsCovering = computed(
  () => workspace.showAiModelSettings || workspace.showAiLanguageSettings,
)
const overlayOpen = computed(() => props.open && !settingsCovering.value)

const theme = ref<ShareCardTheme>('light')
const showQr = ref(true)
const comment = ref('')
const recentFonts = ref<ShareFontChoice[]>([])
const selectedFont = ref<ShareFontChoice>(fallbackShareFont())
const qrDataUrl = ref('')
const SHARE_IMAGE_NAME = 'keepcape.png'
const isExporting = ref(false)
const readyBlob = ref<Blob | null>(null)
let captureToken = 0
const exportHostEl = ref<HTMLElement | null>(null)
const exportWidth = ref(0)
const previewRef = ref<{ layoutWidth: () => number } | null>(null)
const dockRef = ref<InstanceType<typeof ShareCardDock> | null>(null)
let prefsReady = false

const canPickFonts = computed(() => hasHostContext())
const shareDisabled = computed(() => isExporting.value || !readyBlob.value)

const cardProps = computed(() => ({
  sourceText: props.sourceText,
  bookTitle: props.bookTitle,
  resultKind: props.resultKind,
  resultText: props.resultText,
  comment: comment.value,
  imageUrl: props.imageUrl,
  theme: theme.value,
  showQr: showQr.value,
  qrDataUrl: qrDataUrl.value,
  fontFamily: selectedFont.value.family,
}))

const editorOpen = ref(false)
useHistoryLayer(editorOpen, () => emit('close'))
watch(
  () => props.open,
  (open, wasOpen) => {
    editorOpen.value = open
    if (open && wasOpen !== true) {
      comment.value = props.initialComment?.trim() ?? ''
    }
  },
  { immediate: true },
)

const toChoice = (font: { name: string; title?: string; family: string }): ShareFontChoice => ({
  name: font.name,
  title: font.title?.trim() || font.name,
  family: font.family,
})

const resolveShareFont = async (choice: ShareFontChoice) => {
  const loaded = await getHostContext().fontLoader.getFont(choice.name)
  if (loaded.name === choice.name) {
    return loaded
  }
  if (choice.name.startsWith('google:')) {
    const family = choice.name.slice('google:'.length).trim()
    if (family) {
      return createGoogleFont(family)
    }
  }
  return loaded
}

const activateChoice = async (choice: ShareFontChoice, font?: Font) => {
  if (!hasHostContext()) {
    return
  }
  const resolved = font ?? (await resolveShareFont(choice))
  await getHostContext().fontActivator.activateFont(document, resolved)
}

const persist = async () => {
  if (!prefsReady) {
    return
  }
  try {
    await saveShareCardPrefs(hasHostContext() ? getHostContext().storage.kv : undefined, {
      theme: theme.value,
      showQr: showQr.value,
      fontName: selectedFont.value.name,
      recentFonts: recentFonts.value,
    })
  } catch {
    // Sharing still works when preference storage is unavailable.
  }
}

const exportHostStyle = computed(() => ({
  width: exportWidth.value > 0 ? `${exportWidth.value}px` : undefined,
  containerType: 'inline-size',
}))

const refreshShareImage = async () => {
  const token = ++captureToken
  readyBlob.value = null
  await nextTick()
  if (token !== captureToken) {
    return
  }
  const width = previewRef.value?.layoutWidth() ?? 0
  if (width <= 0) {
    return
  }
  exportWidth.value = width
  await nextTick()
  if (token !== captureToken) {
    return
  }
  const node = exportHostEl.value?.querySelector('.share-card')
  if (!(node instanceof HTMLElement) || node.offsetWidth <= 0) {
    return
  }
  const image = node.querySelector('.share-image')
  if (image instanceof HTMLImageElement) {
    try {
      await image.decode()
    } catch {
      // A broken image still leaves the rest of the card shareable.
    }
    if (token !== captureToken) {
      return
    }
  }
  try {
    const blob = await captureShareCard(node, SHARE_CARD_EXPORT_WIDTH / node.offsetWidth)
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

const applyFont = async (choice: ShareFontChoice, font?: Font) => {
  selectedFont.value = choice
  recentFonts.value = rememberShareFont(recentFonts.value, choice)
  await activateChoice(choice, font)
  await persist()
  await nextTick()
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
  const stored = await loadShareCardPrefs(hasHostContext() ? getHostContext().storage.kv : undefined)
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

const onPickCatalogFont = async (font: Font) => {
  await applyFont(toChoice(font), font)
}

const closeEditor = () => {
  emit('close')
}

const onPreviewDismiss = () => {
  dockRef.value?.closePanels()
}

const copyReadyCard = (blob: Blob): Promise<ShareImageOutcome> =>
  getHostContext().services.saveImage.copyExportedImage(blob).then(() => 'copied' as const)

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

watch(
  () => [
    props.sourceText,
    props.bookTitle,
    props.resultKind,
    props.resultText,
    props.imageUrl,
    comment.value,
    showQr.value,
    qrDataUrl.value,
    selectedFont.value.family,
  ],
  () => {
    void refreshShareImage()
  },
)

watch(overlayOpen, async (visible) => {
  if (!visible) {
    captureToken += 1
    readyBlob.value = null
    return
  }
  await nextTick()
  void refreshShareImage()
})
</script>

<template>
  <AppOverlay
    :open="overlayOpen"
    :padded="false"
    overlay-class="z-[80]"
    backdrop-class="bg-black"
    content-class="flex-col"
    :close-on-backdrop="false"
  >
    <div
      class="flex h-full min-h-0 w-full flex-col text-white"
      @pointerdown.stop
    >
      <div class="mx-auto flex w-full max-w-[768px] shrink-0 items-center justify-between px-3 pt-[calc(var(--safe-t)+1rem)]" v-bind="noDragAttrs">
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
        <ShareCardPreview
          ref="previewRef"
          v-model:theme="theme"
          :active="overlayOpen"
          :source-text="sourceText"
          :book-title="bookTitle"
          :result-kind="resultKind"
          :result-text="resultText"
          :comment="comment"
          :image-url="imageUrl"
          :show-qr="showQr"
          :qr-data-url="qrDataUrl"
          :font-family="selectedFont.family"
          @dismiss="onPreviewDismiss"
          @settled="refreshShareImage"
          @layout="refreshShareImage"
        />
      </div>

      <ShareCardDock
        ref="dockRef"
        v-model:comment="comment"
        v-model:theme="theme"
        v-model:show-qr="showQr"
        :open="open"
        :source-text="sourceText"
        :book-title="bookTitle"
        :result-kind="resultKind"
        :result-text="resultText"
        :recent-fonts="recentFonts"
        :selected-font="selectedFont"
        :can-pick-fonts="canPickFonts"
        :share-disabled="shareDisabled"
        :apply-font="(choice) => applyFont(choice)"
        :pick-font="onPickCatalogFont"
        :generate-comment="generateComment"
        @share="publishCard('share')"
        @open-model-settings="emit('openModelSettings')"
        @open-language-settings="emit('openLanguageSettings')"
      />

      <div
        ref="exportHostEl"
        class="pointer-events-none fixed top-0 -left-[12000px]"
        :style="exportHostStyle"
        aria-hidden="true"
      >
        <ShareCard v-bind="cardProps" />
      </div>
    </div>
  </AppOverlay>
</template>
