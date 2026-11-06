<script setup lang="ts">
import { EventNames, Theme, type Reader } from '@foxycape/core/kernal'
import { onBeforeUnmount, ref, watch } from 'vue'
import { isCustomPdfRenderer } from '@/mediaTypes/pdf/CustomPdfRenderer'
import { PdfRenderingQueue } from '@/mediaTypes/pdf/thumbnail/PdfRenderingQueue'
import { PdfThumbnailViewer } from '@/mediaTypes/pdf/thumbnail/PdfThumbnailViewer'

const props = withDefaults(
  defineProps<{
    reader: Reader | null
    active?: boolean
  }>(),
  { active: false },
)

const emit = defineEmits<{
  navigate: []
}>()

const containerRef = ref<HTMLDivElement | null>(null)
let thumbnailViewer: PdfThumbnailViewer | null = null
let renderingQueue: PdfRenderingQueue | null = null

const getRenderer = () => {
  const renderer = props.reader?.getRenderer()
  return isCustomPdfRenderer(renderer) ? renderer : null
}

const disposeViewer = () => {
  thumbnailViewer?.cleanup()
  thumbnailViewer = null
  renderingQueue?.cleanup()
  renderingQueue = null
}

const ensureViewer = () => {
  const container = containerRef.value
  const renderer = getRenderer()
  if (!container || !renderer) {
    return false
  }
  const eventBus = renderer.getEventBus()
  const linkService = renderer.getLinkService()
  if (!eventBus || !linkService) {
    return false
  }
  if (!renderingQueue) {
    // Dedicated thumbnail queue — do not share with the main viewer so
    // visible-area thumbnails are not starved by main-page pre-render.
    renderingQueue = new PdfRenderingQueue()
  }
  if (!thumbnailViewer) {
    thumbnailViewer = new PdfThumbnailViewer(
      container,
      eventBus,
      linkService,
      renderingQueue,
    )
    renderingQueue.setThumbnailViewer(thumbnailViewer)
  }
  renderingQueue.isThumbnailViewEnabled = props.active
  renderingQueue.preferThumbnails = props.active
  return true
}

const syncDocument = async () => {
  if (!ensureViewer() || !thumbnailViewer) {
    return
  }
  const pdfDocument = getRenderer()?.getPdfDocument() ?? null
  await thumbnailViewer.setDocument(pdfDocument)
  if (!pdfDocument) {
    return
  }
  await thumbnailViewer.updatePageLabels()
  if (!props.active) {
    return
  }
  window.setTimeout(() => {
    renderingQueue?.renderHighestPriority()
  }, 200)
}

const onRendererReady = () => {
  void syncDocument()
}

const bindReaderEvents = (reader: Reader | null, previous?: Reader | null) => {
  previous?.events.off(EventNames.RendererLoad, onRendererReady)
  previous?.events.off(EventNames.PdfPagesLoaded, onRendererReady)
  if (!reader) {
    return
  }
  reader.events.on(EventNames.RendererLoad, onRendererReady)
  reader.events.on(EventNames.PdfPagesLoaded, onRendererReady)
}

watch(
  () => props.reader,
  (reader, previous) => {
    disposeViewer()
    bindReaderEvents(reader, previous)
    void syncDocument()
  },
  { immediate: true },
)

watch(containerRef, (container) => {
  if (container) {
    void syncDocument()
  }
})

watch(
  () => props.active,
  (active) => {
    if (renderingQueue) {
      renderingQueue.preferThumbnails = active
      renderingQueue.isThumbnailViewEnabled = active
    }
    if (!active || !thumbnailViewer) {
      return
    }
    window.requestAnimationFrame(() => {
      window.setTimeout(() => {
        renderingQueue?.renderHighestPriority()
      }, 50)
    })
  },
)

const onThumbnailClick = (event: MouseEvent) => {
  const target = event.target as Element | null
  if (!target?.closest?.('.thumbnail, a')) {
    return
  }
  emit('navigate')
}

onBeforeUnmount(() => {
  bindReaderEvents(null, props.reader)
  disposeViewer()
})
</script>

<template>
  <div
    ref="containerRef"
    class="keepcape-pdf-thumbnail-viewer"
    :class="Theme.customScrollerClassName"
    @click="onThumbnailClick"
  />
</template>

<style scoped>
.keepcape-pdf-thumbnail-viewer {
  width: 100%;
  height: 100%;
  overflow: auto;
  padding: 8px;
  text-align: center;
}

:deep(.thumbnailView) {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
}

:deep(.thumbnail) {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  text-decoration: none;
  border: 1px solid var(--border);
  border-radius: 4px;
  overflow: visible;
  transition: border-color 0.2s, box-shadow 0.2s;
  cursor: pointer;
  padding: 4px;
  margin-block-end: 15px;
  width: fit-content;
  margin-inline: 6px;
  color: inherit;
}

:deep(.thumbnail:hover),
:deep(.thumbnail.active) {
  border-color: var(--primary);
  box-shadow: 0 2px 8px color-mix(in srgb, var(--foreground) 12%, transparent);
}

:deep(.thumbnailSelectionRing) {
  display: inline-block;
  background: var(--card);
}

:deep(.thumbnailSelectionRing canvas) {
  display: block;
  max-width: 100%;
  height: auto;
}

:deep(.thumbnail-page-label) {
  text-align: center;
  margin-block-start: 4px;
  font-size: 12px;
  color: var(--muted-foreground);
  white-space: nowrap;
}
</style>
