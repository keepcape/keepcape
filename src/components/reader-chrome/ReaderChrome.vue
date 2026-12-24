<script setup lang="ts">
import { EventNames, type Reader } from '@foxycape/core/kernal'
import { onBeforeUnmount, provide, shallowRef, watch, type Component } from 'vue'
import { FORMAT_CHROME_KEY, type FormatChrome } from '@/reader-api/interaction/formatChrome'
import { resolveReaderInteraction } from '@/reader-api/interaction/registry'
import ReaderSurface from './ReaderSurface.vue'
import type { ReaderOpenSession } from '@/reader/readerOpenSession'

const props = defineProps<{
  reader: Reader | null
  openSession?: ReaderOpenSession | null
  columnId?: string
  tabId?: string
  isEmpty?: boolean
  isReady?: boolean
  getTranslationHint?: () => string | undefined | Promise<string | undefined>
}>()

const emit = defineEmits<{
  close: []
  openFile: [file: File]
  openFromShelf: []
  openSample: []
}>()

const formatChrome = shallowRef<FormatChrome | null>(null)
provide(FORMAT_CHROME_KEY, formatChrome)

const interaction = shallowRef<Component | null>(null)
let request = 0
let unbindRenderer: (() => void) | undefined

const clearInteraction = () => {
  interaction.value = null
  formatChrome.value = null
}

const loadInteraction = async (reader: Reader) => {
  const current = ++request
  const component = await resolveReaderInteraction(reader)
  if (current !== request || props.reader !== reader) {
    return
  }
  interaction.value = component ?? null
}

const bindReader = (reader: Reader | null) => {
  unbindRenderer?.()
  unbindRenderer = undefined
  request += 1
  if (!reader) {
    clearInteraction()
    return
  }
  const onRenderer = () => {
    void loadInteraction(reader)
  }
  reader.events.on(EventNames.RendererLoad, onRenderer)
  unbindRenderer = () => {
    reader.events.off(EventNames.RendererLoad, onRenderer)
  }
  if (typeof reader.getRenderer === 'function' && reader.getRenderer()) {
    void loadInteraction(reader)
  }
}

watch(() => props.reader, bindReader, { immediate: true })

onBeforeUnmount(() => {
  unbindRenderer?.()
})
</script>

<template>
  <ReaderSurface
    :reader="reader"
    :open-session="openSession"
    :column-id="columnId"
    :tab-id="tabId"
    :is-empty="isEmpty"
    :is-ready="isReady"
    :get-translation-hint="getTranslationHint"
    @close="emit('close')"
    @open-file="emit('openFile', $event)"
    @open-from-shelf="emit('openFromShelf')"
    @open-sample="emit('openSample')"
  >
    <slot />
  </ReaderSurface>
  <component
    :is="interaction"
    v-if="interaction && reader"
    :reader="reader"
  />
</template>
