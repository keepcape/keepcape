<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { ImagePlus, ArrowUp , Square, X } from '@lucide/vue'
import { ReaderHub } from '@foxycape/core/ReaderHub'
import {
  CHAT_IMAGE_ACCEPT,
  CHAT_IMAGE_MAX_COUNT,
  isChatImageFile,
  prepareChatImage,
  type ChatImagePorts,
  type PreparedChatImage,
} from '@/ai/chat/prepareChatImages'
import { Button } from '@/components/ui/button'
import { useLocale } from '@/i18n'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import type { DocumentCitation } from '@/ai/chat'

const props = defineProps<{
  modelValue: string
  generating?: boolean
  disabled?: boolean
  quote?: DocumentCitation
  seedImages?: string[]
  seedRevision?: number
  worker?: ChatImagePorts
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string]
  submit: [images: string[]]
  stop: []
  'clear-quote': []
  'goto-quote': [citation: DocumentCitation]
  'book-image-cleared': []
}>()

const { t } = useLocale()
const inputEl = ref<HTMLTextAreaElement | null>(null)
const fileEl = ref<HTMLInputElement | null>(null)
type ComposerImage = PreparedChatImage & { fromBook?: boolean }
const images = ref<ComposerImage[]>([])
const isPreparingImages = ref(false)

const remainingImageSlots = computed(() => CHAT_IMAGE_MAX_COUNT - images.value.length)

const canSubmit = computed(
  () =>
    !props.disabled &&
    !props.generating &&
    !isPreparingImages.value &&
    (props.modelValue.trim().length > 0 || images.value.length > 0),
)

const quotePreview = computed(() => (props.quote?.snippet ?? '').replace(/\s+/g, ' ').trim())

const notify = (message: string) => {
  const notifier =
    ReaderHub.getFocusReader()?.notifier ??
    ReaderHub.getActiveReader()?.notifier ??
    ReaderHub.readers[0]?.notifier
  notifier?.info(message)
}

const autosize = () => {
  const el = inputEl.value
  if (!el) {
    return
  }
  el.style.height = 'auto'
  const min = 28
  const max = 240
  el.style.height = `${Math.min(max, Math.max(min, el.scrollHeight))}px`
}

watch(
  () => props.modelValue,
  async () => {
    await nextTick()
    autosize()
    if (document.activeElement !== inputEl.value) {
      inputEl.value?.focus()
    }
  },
)

const onInput = (event: Event) => {
  emit('update:modelValue', (event.target as HTMLTextAreaElement).value)
  autosize()
}

const onKeydown = (event: KeyboardEvent) => {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) {
    return
  }
  event.preventDefault()
  if (canSubmit.value) {
    submit()
  }
}

const submit = () => {
  if (!canSubmit.value) {
    return
  }
  const urls = images.value.map((item) => item.dataUrl)
  images.value = []
  emit('submit', urls)
}

const openFilePicker = () => {
  if (props.disabled || props.generating || remainingImageSlots.value <= 0) {
    return
  }
  fileEl.value?.click()
}

const addFiles = async (files: FileList | null) => {
  if (!files?.length) {
    return
  }
  isPreparingImages.value = true
  try {
    for (const file of Array.from(files)) {
      if (images.value.length >= CHAT_IMAGE_MAX_COUNT) {
        notify(
          t('reader.maxAiImageCount', 'A chat turn supports up to {imageCount} images', {
            imageCount: CHAT_IMAGE_MAX_COUNT,
          }),
        )
        break
      }
      if (!isChatImageFile(file)) {
        notify(t('reader.aiImageTypeHint', 'Only jpg and png are supported'))
        continue
      }
      if (!props.worker) {
        continue
      }
      const prepared = await prepareChatImage(props.worker, file)
      if (images.value.some((item) => item.key === prepared.key)) {
        notify(t('reader.aiImageAlreadyAdded', 'This image is already attached'))
        continue
      }
      images.value = [...images.value, prepared]
    }
  } catch (error) {
    notify(error instanceof Error ? error.message : String(error))
  } finally {
    isPreparingImages.value = false
    if (fileEl.value) {
      fileEl.value.value = ''
    }
  }
}

const removeImage = (key: string) => {
  const target = images.value.find((item) => item.key === key)
  images.value = images.value.filter((item) => item.key !== key)
  if (target?.fromBook && !images.value.some((item) => item.fromBook)) {
    emit('book-image-cleared')
  }
}

const applySeedImages = () => {
  const urls = props.seedImages ?? []
  if (!urls.length) {
    const hadBookImage = images.value.some((item) => item.fromBook)
    if (!hadBookImage) {
      return
    }
    images.value = images.value.filter((item) => !item.fromBook)
    emit('book-image-cleared')
    return
  }
  const seeded = urls.map((dataUrl, index) => ({
    key: `book-${props.seedRevision}-${index}`,
    dataUrl,
    fromBook: true,
  }))
  const rest = images.value.filter((item) => !item.fromBook)
  images.value = [...seeded, ...rest].slice(0, CHAT_IMAGE_MAX_COUNT)
}

watch(
  () => props.seedRevision,
  () => {
    applySeedImages()
  },
  { immediate: true },
)
</script>

<template>
  <div class="mx-auto w-full max-w-[800px] shrink-0 px-2 pt-1 pb-2">
    <div class="rounded-3xl border border-border bg-background">
      <div
        v-if="quote && quotePreview"
        class="flex items-start gap-1.5 border-b border-border px-3 py-3 text-xs text-muted-foreground"
      >
        <button
          type="button"
          class="min-w-0 flex-1 truncate text-start hover:text-foreground"
          :title="t('reader.jumpToOriginal', 'Go to original')"
          @click="emit('goto-quote', quote)"
        >
          {{ quotePreview }}
        </button>
        <button
          type="button"
          class="-mx-2 -mt-1.5 -mb-2 flex size-8 shrink-0 items-center justify-center rounded-full hover:bg-muted hover:text-foreground"
          :title="t('reader.removeQuote', 'Remove quote')"
          @click="emit('clear-quote')"
        >
          <X class="size-3.5" />
        </button>
      </div>
      <div v-if="images.length || isPreparingImages" class="flex flex-wrap items-center gap-1.5 px-2.5 pt-2">
        <div v-for="item in images" :key="item.key" class="relative">
          <img
            :src="item.dataUrl"
            alt=""
            class="mt-0.5 max-h-[60px] max-w-[60px] rounded-sm object-contain"
          >
          <button
            type="button"
            class="absolute -end-3 -top-2.5 flex size-8 items-center justify-center rounded-full text-primary-foreground [@media(hover:hover)]:hover:bg-primary/90"
            :title="t('reader.removeImage', 'Remove image')"
            @click="removeImage(item.key)"
          >
            <span class="flex size-4 items-center justify-center rounded-full bg-primary">
              <X class="size-2.5" />
            </span>
          </button>
        </div>
        <div
          v-if="isPreparingImages"
          class="size-4 animate-pulse rounded-sm bg-muted"
        />
      </div>
      <div class="flex items-end gap-0.5 px-1 py-1">
        <input
          ref="fileEl"
          type="file"
          class="hidden"
          :accept="CHAT_IMAGE_ACCEPT"
          multiple
          :disabled="disabled || generating || remainingImageSlots <= 0"
          @change="addFiles(($event.target as HTMLInputElement).files)"
        >
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          class="mb-0.5 shrink-0 rounded-full  [@media(hover:none)]:hover:bg-transparent"
          :disabled="disabled || generating || remainingImageSlots <= 0"
          :title="t('reader.attachImage', 'Image')"
          @click="openFilePicker"
        >
          <ImagePlus class="size-4 text-muted-foreground hover:text-foreground" />
        </Button>
        <textarea
          ref="inputEl"
          :value="modelValue"
          rows="1"
          :placeholder="quote ? t('reader.aiAskAboutQuote', 'Ask about this passage…') : t('reader.aiInputPlaceholder', 'Ask AI …')"
          :disabled="disabled"
          class="min-h-8 min-w-0 flex-1 resize-none bg-transparent py-1 text-sm outline-none"
          :class="[THIN_SCROLLBAR_CLASS]"
          @input="onInput"
          @keydown="onKeydown"
        />
        <Button
          v-if="generating"
          type="button"
          size="icon-sm"
          class="mb-0.5 me-1 shrink-0 rounded-full"
          :title="t('reader.stopGenerating', 'Stop')"
          @click="emit('stop')"
        >
          <Square class="size-3.5 fill-current" />
        </Button>
        <Button
          v-else
          type="button"
          size="icon-sm"
          class="mb-0.5 me-1 shrink-0 rounded-full"
          :disabled="!canSubmit"
          :title="t('reader.send', 'Send')"
          @click="submit"
        >
          <ArrowUp  class="size-5" />
        </Button>
      </div>
    </div>
  </div>
</template>
