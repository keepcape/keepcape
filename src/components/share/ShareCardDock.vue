<script setup lang="ts">
import type { Font } from '@foxycape/core/kernal'
import { Check, ChevronDown, ChevronLeft, ChevronRight, Ellipsis, LoaderCircle, Maximize2, Minimize2, PencilSparkles, Share2, Sparkles, Type } from '@lucide/vue'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { Button } from '@/components/ui/button'
import FontFamilyPicker from '@/components/reader-settings/FontFamilyPicker.vue'
import SettingSwitch from '@/components/reader-settings/SettingSwitch.vue'
import { useHistoryLayer } from '@/composables'
import { useLocale } from '@/i18n'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import type { ShareCommentRequest } from '@/services/share/card/generateShareComment'
import { shareCardThemes, sharePaperIsLight } from '@/services/share/card/shareCardThemes'
import type { ShareCardTheme, ShareFontChoice, ShareResultKind } from '@/services/share/card/types'

const props = defineProps<{
  open: boolean
  sourceText: string
  bookTitle?: string
  resultKind?: ShareResultKind | null
  resultText?: string
  recentFonts: ShareFontChoice[]
  selectedFont: ShareFontChoice
  canPickFonts: boolean
  shareDisabled: boolean
  applyFont: (choice: ShareFontChoice) => Promise<void>
  pickFont: (font: Font) => Promise<void>
  generateComment?: (input: ShareCommentRequest) => Promise<string>
}>()

const comment = defineModel<string>('comment', { required: true })
const theme = defineModel<ShareCardTheme>('theme', { required: true })
const showQr = defineModel<boolean>('showQr', { required: true })

const emit = defineEmits<{
  share: []
  openModelSettings: []
  openLanguageSettings: []
}>()

const { t } = useLocale()

type Panel = 'none' | 'fonts' | 'fontPicker' | 'comment' | 'more'

const panel = ref<Panel>('none')
const fontListEl = ref<HTMLElement | null>(null)
const commentDraft = ref('')
const commentExpanded = ref(false)
const aiMenuOpen = ref(false)
const isGenerating = ref(false)
const commentError = ref('')
let commentAbort: AbortController | undefined

const fontsOpen = computed(() => panel.value === 'fonts' || panel.value === 'fontPicker')
const fontPickerOpen = computed(() => panel.value === 'fontPicker')
const commentOpen = computed(() => panel.value === 'comment')
const moreOpen = computed(() => panel.value === 'more')

const reset = () => {
  commentAbort?.abort()
  commentAbort = undefined
  comment.value = ''
  commentDraft.value = ''
  commentError.value = ''
  commentExpanded.value = false
  aiMenuOpen.value = false
  if (panel.value === 'comment') {
    panel.value = 'none'
  }
}

watch(
  () => props.open,
  (open, wasOpen) => {
    if (open && !wasOpen) {
      reset()
    }
  },
)
watch(
  () => [props.sourceText, props.resultKind, props.resultText] as const,
  () => {
    if (props.open) {
      reset()
    }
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

const closePanels = () => {
  if (panel.value === 'none') {
    return
  }
  commentExpanded.value = false
  aiMenuOpen.value = false
  panel.value = 'none'
}

const openFonts = () => {
  panel.value = 'fonts'
}

const scrollSelectedFontIntoView = async () => {
  await nextTick()
  const selected = fontListEl.value?.querySelector('[data-share-font-selected]')
  if (selected instanceof HTMLElement) {
    selected.scrollIntoView({ block: 'nearest' })
  }
}

watch(panel, (value) => {
  if (value === 'fonts') {
    void scrollSelectedFontIntoView()
  }
})

const openFontPicker = () => {
  panel.value = 'fontPicker'
}

const closeFontPicker = () => {
  panel.value = 'fonts'
}

const onApplyRecent = (font: ShareFontChoice) => {
  void props.applyFont(font)
}

const onPickCatalogFont = async (font: Font) => {
  await props.pickFont(font)
}

const openComment = () => {
  commentDraft.value = comment.value
  panel.value = 'comment'
}

const confirmComment = () => {
  comment.value = commentDraft.value.trim()
  commentExpanded.value = false
  panel.value = 'none'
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

const commentErrorMessage = (error: unknown) => {
  const code =
    error && typeof error === 'object' && 'code' in error
      ? (error as { code?: unknown }).code
      : undefined
  if (code === 'no-ai-token') {
    return t('share_insufficient_ai_tokens', 'Official quota is used up')
  }
  if (code === 34 || code === '34') {
    return t('share_require_login', 'Please log in to use this feature')
  }
  return t('reader.shareCommentFailed', 'Could not write a comment')
}

const onGenerateComment = async () => {
  if (!props.generateComment || isGenerating.value) {
    return
  }
  commentAbort?.abort()
  const abort = new AbortController()
  commentAbort = abort
  commentError.value = ''
  isGenerating.value = true
  try {
    commentDraft.value = await props.generateComment({
      sourceText: props.sourceText,
      bookTitle: props.bookTitle,
      resultKind: props.resultKind,
      resultText: props.resultText,
      signal: abort.signal,
    })
    commentError.value = ''
  } catch (error) {
    if (abort.signal.aborted) {
      return
    }
    commentError.value = commentErrorMessage(error)
  } finally {
    if (commentAbort === abort) {
      isGenerating.value = false
    }
  }
}

watch(panel, (next, previous) => {
  if (previous === 'comment' && next !== 'comment') {
    commentError.value = ''
  }
})

const closeAiMenuOnOutside = (event: PointerEvent) => {
  const target = event.target
  if (target instanceof Element && target.closest('[data-share-ai-menu]')) {
    return
  }
  aiMenuOpen.value = false
}

watch(aiMenuOpen, (open) => {
  if (open) {
    document.addEventListener('pointerdown', closeAiMenuOnOutside, true)
    return
  }
  document.removeEventListener('pointerdown', closeAiMenuOnOutside, true)
})

onBeforeUnmount(() => {
  commentAbort?.abort()
  document.removeEventListener('pointerdown', closeAiMenuOnOutside, true)
})

defineExpose({ closePanels })
</script>

<template>
  <div class="relative shrink-0">
    <div
      class="mx-auto w-full max-w-[768px] px-3 pt-2 pb-4"
      :class="panel !== 'none' ? 'pointer-events-none invisible' : ''"
      :inert="panel !== 'none'"
    >
      <div class="flex items-center justify-around rounded-full border border-white/25 bg-white/20 px-2 py-1.5 text-white shadow-[0_8px_32px_rgba(0,0,0,0.28)] backdrop-blur-xl">
        <button
          v-for="action in [
            { id: 'share', label: t('reader.share', 'Share'), icon: 'share' },
            { id: 'font', label: t('reader.shareFont', 'Font'), icon: 'font' },
            { id: 'comment', label: t('reader.shareWriteComment', 'Write a note'), icon: 'comment' },
            { id: 'more', label: t('reader.shareMore', 'More'), icon: 'more' },
          ]"
          :key="action.id"
          type="button"
          class="inline-flex size-11 items-center justify-center rounded-full text-white hover:bg-white/15 disabled:opacity-50"
          :aria-label="action.label"
          :title="action.label"
          :disabled="action.id === 'share' && shareDisabled"
          @click="action.id === 'share' ? emit('share') : action.id === 'font' ? openFonts() : action.id === 'comment' ? openComment() : openMore()"
        >
          <LoaderCircle
            v-if="action.id === 'share' && shareDisabled"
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

    <section
      v-if="panel !== 'none'"
      class="mx-auto flex w-full max-w-[768px] flex-col overflow-hidden bg-popover text-popover-foreground shadow-lg pb-4"
      :class="commentExpanded && panel === 'comment'
        ? 'fixed inset-y-0 left-1/2 z-20 h-dvh -translate-x-1/2 rounded-none p-safe'
        : 'absolute inset-x-0 bottom-0 z-10 max-h-[min(70vh,560px)] rounded-t-2xl'"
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
        ref="fontListEl"
        class="max-h-[min(48vh,420px)] overflow-auto"
        :class="THIN_SCROLLBAR_CLASS"
      >
        <button
          v-for="font in recentFonts"
          :key="font.name"
          type="button"
          class="flex w-full items-center gap-3 px-4 py-3 text-start hover:bg-accent"
          :data-share-font-selected="font.name === selectedFont.name ? '' : undefined"
          @click="onApplyRecent(font)"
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
        <div v-if="generateComment" class="mt-3 flex flex-col gap-2">
          <div class="flex items-center gap-2">
            <div class="flex overflow-hidden rounded-md bg-secondary text-secondary-foreground">
              <Button
                type="button"
                variant="secondary"
                class="rounded-none text-xs shadow-none"
                :disabled="isGenerating"
                @click="onGenerateComment"
              >
                <LoaderCircle
                  v-if="isGenerating"
                  class="size-4 animate-spin"
                />
                <Sparkles
                  v-else
                  class="size-4"
                  :stroke-width="1.5"
                />
                {{ t('reader.shareGenerateComment', 'Write with AI') }}
              </Button>
              <PopoverRoot v-model:open="aiMenuOpen">
                <PopoverTrigger as-child>
                  <Button
                    type="button"
                    variant="secondary"
                    class="rounded-none border-s border-border px-1.5! text-xs shadow-none"
                    data-share-ai-menu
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
                    data-share-ai-menu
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
          <p
            v-if="commentError"
            class="text-sm text-destructive"
            role="alert"
          >
            {{ commentError }}
          </p>
        </div>
      </div>

      <div
        v-else
        class="flex flex-col gap-2 pb-2"
      >
        <div class="flex items-center justify-between gap-3 px-4 py-3">
          <span class="shrink-0 text-sm">{{ t('reader.shareCardTheme', 'Card theme') }}</span>
          <div class="flex min-w-0 flex-1 flex-wrap justify-end gap-2">
            <button
              v-for="item in shareCardThemes"
              :key="item.id"
              type="button"
              class="inline-flex size-8 items-center justify-center"
              :aria-label="t(item.labelKey, item.labelFallback)"
              :aria-pressed="theme === item.id"
              @click="theme = item.id"
            >
              <span
                class="inline-flex size-7 origin-center items-center justify-center rounded-full border transition-transform duration-150 ease-out hover:scale-[calc(8/7)]"
                :class="sharePaperIsLight(item.palette.background) ? 'border-black/10' : 'border-white/20'"
                :style="{ background: item.palette.background }"
              >
                <Check
                  v-if="theme === item.id"
                  class="size-3.5"
                  :style="{ color: item.palette.ink }"
                />
              </span>
            </button>
          </div>
        </div>
        <SettingSwitch
          class="px-4"
          v-model="showQr"
          :label="t('reader.shareShowQr', 'Show QR code')"
        />
      </div>
    </section>
  </div>
</template>
