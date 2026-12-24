/**
 * Isolation probe for bookshelf cover-update jank.
 * Skipped in normal `vitest run`. Enable with PROBE=1:
 *
 *   PROBE=1 npx vitest run tests/perf/bookshelf-cover-update.probe.test.ts
 *
 * jsdom can measure Vue reactivity + VDOM patch. It cannot measure
 * real image decode, RecycleScroller layout, or vsync dropped frames.
 */
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { computed, defineComponent, nextTick } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ResourceItem from '@/components/bookshelf/ResourceItem.vue'
import type { Resource } from '@/resource'
import { useBookshelfStore } from '@/stores/useBookshelfStore'
import { setHostContext } from '@/hostContext'
import type { IBookshelfPorts } from '@/bookshelf/IBookshelfPorts'

const shelfPorts = () =>
  ({
    owner: { getOwnerId: async () => 'probe' },
    storage: { cover: { get: async () => undefined } },
  }) as unknown as IBookshelfPorts

const TINY_JPEG =
  'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wAAAAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgI/8AAEQgAAQABAwEiAAIRAQMRAf/EABQBAQAAAAAAAAAAAAAAAAAAAAj/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAGf/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPwB//9k='

const LARGE_JPEG = `data:image/jpeg;base64,${'A'.repeat(80_000)}`

type Sample = {
  name: string
  median: number
  min: number
  max: number
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)] ?? 0
}

const createBook = (index: number, coverStatus: Resource['coverStatus'] = 'pending'): Resource => ({
  id: index + 1,
  simpleId: `simple-${index}`,
  fileName: `book-${index}.pdf`,
  title: `Book ${index}`,
  extension: '.pdf',
  coverStatus,
  coverErrorCount: 0,
})

const VisibleBooks = defineComponent({
  props: {
    limit: { type: Number, required: true },
    stub: { type: Boolean, default: false },
  },
  setup(props) {
    const bookshelf = useBookshelfStore()
    const items = computed(() => bookshelf.filteredResources.slice(0, props.limit))
    return { items, bookshelf }
  },
  template: `
    <div>
      <template v-if="stub">
        <div
          v-for="resource in items"
          :key="resource.simpleId"
        >{{ resource.title }}</div>
      </template>
      <template v-else>
        <ResourceItem
          v-for="resource in items"
          :key="resource.simpleId"
          :resource="resource"
          mode="grid"
        />
      </template>
    </div>
  `,
  components: { ResourceItem },
})

const formatRow = (sample: Sample) =>
  `${sample.name.padEnd(42)}  med ${sample.median.toFixed(2).padStart(7)}ms  min ${sample.min.toFixed(2).padStart(7)}ms  max ${sample.max.toFixed(2).padStart(7)}ms`

describe.skipIf(!process.env.PROBE)('bookshelf cover update cost probe', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('compares store writes against visible-item Vue patches', async () => {
    setHostContext({
      baseUrl: 'http://localhost/',
      services: { googleDrive: {}, collectedImage: {}, saveImage: {} },
    } as never)
    const pinia = createPinia()
    setActivePinia(pinia)
    const bookshelf = useBookshelfStore()
    vi.spyOn(bookshelf, 'prepareCover').mockImplementation(() => undefined)

    const seed = (count: number) => {
      bookshelf.resources = Array.from({ length: count }, (_, index) => createBook(index))
      bookshelf.extractingSimpleId = ''
    }

    const time = async (setup: () => void, mutate: () => void, runs = 10): Promise<Omit<Sample, 'name'>> => {
      const samples: number[] = []
      for (let i = 0; i < 3 + runs; i += 1) {
        setup()
        await nextTick()
        const started = performance.now()
        mutate()
        await nextTick()
        if (i >= 3) {
          samples.push(performance.now() - started)
        }
      }
      return { median: median(samples), min: Math.min(...samples), max: Math.max(...samples) }
    }

    const applyOneCover = (cover: string) => {
      const current = bookshelf.resources[0]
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

    const results: Sample[] = []
    const record = async (name: string, setup: () => void, mutate: () => void) => {
      results.push({ name, ...(await time(setup, mutate)) })
    }

    const mountList = (limit: number, stub = false) =>
      mount(VisibleBooks, {
        props: { limit, stub },
        global: { plugins: [pinia] },
      })

    await record('store only / applyCover + large jpeg', () => seed(200), () => applyOneCover(LARGE_JPEG))
    await record('store only / extractingSimpleId', () => seed(200), () => {
      bookshelf.extractingSimpleId = 'simple-0'
    })

    const list24 = mountList(24)
    await record('24 ResourceItems / extractingSimpleId', () => seed(200), () => {
      bookshelf.extractingSimpleId = 'simple-0'
    })
    await record('24 ResourceItems / applyCover after prepare', () => {
      seed(200)
      const current = bookshelf.resources[0]
      if (current) {
        bookshelf.prepareCover(shelfPorts(), current)
      }
    }, () => applyOneCover(LARGE_JPEG))
    await record('24 ResourceItems / resources only', () => seed(200), () => {
      const current = bookshelf.resources[0]
      if (current) {
        bookshelf.resources = [{ ...current, coverStatus: 'done' }, ...bookshelf.resources.slice(1)]
      }
    })
    await record('24 ResourceItems / applyCover + tiny jpeg', () => seed(200), () => applyOneCover(TINY_JPEG))
    await record('24 ResourceItems / applyCover + large jpeg', () => seed(200), () => applyOneCover(LARGE_JPEG))
    list24.unmount()

    const stub24 = mountList(24, true)
    await record('24 text stubs / applyCover + large jpeg', () => seed(200), () => applyOneCover(LARGE_JPEG))
    stub24.unmount()

    const list200 = mountList(200)
    await record('200 ResourceItems / applyCover + large jpeg', () => seed(200), () => applyOneCover(LARGE_JPEG))
    list200.unmount()

    const report = [
      'Bookshelf cover-update probe (jsdom Vue patch, not image decode)',
      ...results.map(formatRow),
    ].join('\n')
    process.stdout.write(`\n${report}\n\n`)

    const byName = Object.fromEntries(results.map((row) => [row.name, row.median]))
    const visible24 = byName['24 ResourceItems / applyCover + large jpeg'] ?? 0
    const all200 = byName['200 ResourceItems / applyCover + large jpeg'] ?? 0
    const storeOnly = byName['store only / applyCover + large jpeg'] ?? 0

    expect(visible24).toBeGreaterThan(storeOnly)
    expect(all200).toBeGreaterThan(visible24)
    expect(visible24).toBeGreaterThan(0)
  }, 60_000)
})
