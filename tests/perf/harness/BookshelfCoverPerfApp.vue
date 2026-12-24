<script setup lang="ts">
import { computed, nextTick, onMounted } from 'vue'
import { RecycleScroller } from 'vue-virtual-scroller'
import 'vue-virtual-scroller/index.css'
import FolderTree from '@/components/bookshelf/FolderTree.vue'
import ResourceItem from '@/components/bookshelf/ResourceItem.vue'
import { SMALL_SCROLLBAR_CLASS } from '@/styles/thinScrollbar.ts'
import { resourceKey, type Resource } from '@/resource'
import { useBookshelfStore } from '@/stores/useBookshelfStore'
import { useBookshelfViewport } from '@/components/bookshelf/useBookshelfViewport'

import type { ProbeResult } from './perf-api'

type ListMode = 'virtual' | 'flat' | 'text'

const SCROLL_BUFFER = 400
const bookshelf = useBookshelfStore()
const { viewportRef, scrollerRef, gridLayout, scrollerRows } = useBookshelfViewport()

const listMode = computed<ListMode>(() => {
  const mode = new URLSearchParams(window.location.search).get('mode')
  if (mode === 'flat' || mode === 'text') {
    return mode
  }
  return 'virtual'
})

const createBook = (index: number): Resource => ({
  id: index + 1,
  simpleId: `simple-${index}`,
  fileName: `book-${index}.pdf`,
  title: `Book ${index}`,
  extension: '.pdf',
  coverStatus: 'pending',
  coverErrorCount: 0,
})

const seed = (count: number) => {
  bookshelf.displayMode = 'grid'
  bookshelf.folders = Array.from({ length: 24 }, (_, index) => ({
    id: `folder-${index}`,
    parentId: null,
    name: `Folder ${index}`,
    sortOrder: index,
  }))
  bookshelf.resources = Array.from({ length: count }, (_, index) => ({
    ...createBook(index),
    folderId: `folder-${index % 24}`,
  }))
  bookshelf.extractingSimpleId = ''
}

const createCoverDataUrl = async (size: number) => {
  const canvas = new OffscreenCanvas(size, size)
  const context = canvas.getContext('2d')
  if (!context) {
    throw new Error('Failed to get canvas context')
  }
  const image = context.createImageData(size, size)
  const pixels = image.data
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i] = (i * 37) & 255
    pixels[i + 1] = (i * 17) & 255
    pixels[i + 2] = (i * 9) & 255
    pixels[i + 3] = 255
  }
  context.putImageData(image, 0, 0)
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 })
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read cover'))
    reader.readAsDataURL(blob)
  })
}

const waitPaint = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => resolve())
    })
  })

const decodeVisibleCovers = async () => {
  const images = [...document.querySelectorAll<HTMLImageElement>('img')].filter((image) =>
    image.src.startsWith('data:image/'),
  )
  await Promise.all(images.map((image) => image.decode().catch(() => undefined)))
  return images.length
}

const measure = async (name: string, mutate: () => void): Promise<ProbeResult> => {
  const longTasks: number[] = []
  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      longTasks.push(entry.duration)
    }
  })
  try {
    observer.observe({ type: 'longtask', buffered: false })
  } catch {
    // Firefox / some Chrome profiles
  }
  const started = performance.now()
  mutate()
  await nextTick()
  const afterVue = performance.now()
  const visibleCovers = await decodeVisibleCovers()
  const afterDecode = performance.now()
  observer.disconnect()
  return {
    name,
    vueMs: afterVue - started,
    decodeMs: afterDecode - afterVue,
    paintMs: 0,
    totalMs: afterDecode - started,
    longTaskMs: longTasks.reduce((sum, value) => sum + value, 0),
    imgCount: document.querySelectorAll('img').length,
    visibleCovers,
  }
}

const applyCoverAt = (index: number, cover: string) => {
  const current = bookshelf.resources[index]
  if (!current) {
    return
  }
  bookshelf.applyCoverExtractResult({
    resource: { ...current, coverStatus: 'done' },
    cover: {
      ownerId: 'probe',
      simpleId: current.simpleId ?? '',
      cover,
    },
  })
}

const exposeApi = () => {
  bookshelf.prepareCover = () => undefined
  Object.assign(window, {
    __bookshelfPerf: {
      seed,
      ready: async (count: number) => {
        seed(count)
        await nextTick()
        await waitPaint()
      },
      warmVisibleCovers: async (count: number, size = 250) => {
        for (let index = 0; index < count; index += 1) {
          applyCoverAt(index, await createCoverDataUrl(size))
          await nextTick()
        }
        await waitPaint()
      },
      listMode: () => listMode.value,
      visibleCount: () => document.querySelectorAll('[data-id^="bookshelf-item-"]').length,
      applyPhotoCover: async (index: number, size = 250) => {
        const cover = await createCoverDataUrl(size)
        return measure(`apply photo cover #${index}`, () => applyCoverAt(index, cover))
      },
      applyEmptyCover: async (index: number) =>
        measure(`apply empty cover #${index}`, () => applyCoverAt(index, '')),
      setExtracting: async (index: number) =>
        measure(`extractingSimpleId #${index}`, () => {
          bookshelf.extractingSimpleId = bookshelf.resources[index]?.simpleId ?? ''
        }),
      applyManyPhotoCovers: async (count: number, size = 250) => {
        const results: ProbeResult[] = []
        for (let index = 0; index < count; index += 1) {
          results.push(await window.__bookshelfPerf.applyPhotoCover(index, size))
        }
        return results
      },
      scrollAndMeasure: async (steps = 10, delta = 360) => {
        const scroller = document.querySelector<HTMLElement>('.bookshelf-grid__scroller, .bookshelf-list__scroller')
        if (!scroller) {
          return { count: 0, maxMs: 0, medianMs: 0 }
        }
        const durations: number[] = []
        const observer = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            durations.push(entry.duration)
          }
        })
        try {
          observer.observe({ type: 'longtask', buffered: false })
        } catch {
          //
        }
        for (let step = 0; step < steps; step += 1) {
          scroller.scrollTop += delta
          await waitPaint()
        }
        observer.disconnect()
        const sorted = [...durations].sort((left, right) => left - right)
        return {
          count: durations.length,
          maxMs: sorted.at(-1) ?? 0,
          medianMs: sorted[Math.floor(sorted.length / 2)] ?? 0,
        }
      },
    } satisfies Window['__bookshelfPerf'],
  })
}

onMounted(async () => {
  exposeApi()
  seed(80)
  await nextTick()
  await waitPaint()
})
</script>

<template>
  <div class="flex h-screen w-screen bg-background text-foreground">
    <FolderTree class="h-full w-64 shrink-0 border-e" />
    <div
      v-if="listMode === 'text'"
      ref="viewportRef"
      class="h-full min-w-0 flex-1 overflow-auto p-3"
    >
      <div
        v-for="resource in bookshelf.filteredResources"
        :key="resource.simpleId"
        class="truncate py-1 text-sm"
      >
        {{ resource.title }}
      </div>
    </div>
    <div
      v-else-if="listMode === 'flat'"
      ref="viewportRef"
      class="h-full min-w-0 flex-1 overflow-auto p-3"
    >
      <div
        class="grid justify-center gap-3"
        :style="{ gridTemplateColumns: `repeat(${gridLayout.columnCount}, ${gridLayout.cellWidth}px)` }"
      >
        <ResourceItem
          v-for="resource in bookshelf.filteredResources"
          :key="resourceKey(resource)"
          :resource="resource"
          mode="grid"
        />
      </div>
    </div>
    <div
      v-else
      ref="viewportRef"
      class="h-full min-h-0 min-w-0 flex-1 overflow-hidden"
    >
      <RecycleScroller
        ref="scrollerRef"
        class="bookshelf-grid__scroller h-full w-full"
        :class="SMALL_SCROLLBAR_CLASS"
        data-id="bookshelf-grid"
        :items="scrollerRows"
        :item-size="gridLayout.itemSize"
        :buffer="SCROLL_BUFFER"
        :skip-hover="true"
        key-field="id"
      >
        <template #default="{ item: row }">
          <div
            class="bookshelf-grid__row"
            :style="{
              '--bookshelf-columns': gridLayout.columnCount,
              '--bookshelf-cell-width': `${gridLayout.cellWidth}px`,
              '--bookshelf-col-gap': `${gridLayout.colGap}px`,
              '--bookshelf-row-pad-y': `${gridLayout.rowGap / 2}px`,
              '--bookshelf-pad-x': `${gridLayout.padX}px`,
            }"
          >
            <ResourceItem
              v-for="(resource, columnIndex) in row.items"
              :key="columnIndex"
              :resource="resource"
              mode="grid"
            />
          </div>
        </template>
      </RecycleScroller>
    </div>
  </div>
</template>

<style scoped>
.bookshelf-grid__scroller {
  position: relative;
  overflow-x: hidden;
  overflow-y: auto;
}

.bookshelf-grid__scroller :deep(.vue-recycle-scroller__item-wrapper),
.bookshelf-grid__scroller :deep(.vue-recycle-scroller__item-view) {
  box-sizing: border-box;
  width: 100%;
}

.bookshelf-grid__row {
  display: grid;
  box-sizing: border-box;
  height: 100%;
  padding: var(--bookshelf-row-pad-y) var(--bookshelf-pad-x);
  grid-template-columns: repeat(var(--bookshelf-columns), var(--bookshelf-cell-width));
  column-gap: var(--bookshelf-col-gap);
  justify-content: center;
}
</style>
