import { expect, test, type CDPSession, type Page } from '@playwright/test'
import type { ProbeResult } from '../perf/harness/perf-api'

type MetricMap = Record<string, number>

type Combined = {
  label: string
  vueMs: number
  decodeMs: number
  layoutMs: number
  styleMs: number
  scriptMs: number
  taskMs: number
  layoutCount: number
  styleCount: number
}

const toMap = (metrics: { metrics: { name: string; value: number }[] }): MetricMap =>
  Object.fromEntries(metrics.metrics.map((item) => [item.name, item.value]))

const delta = (before: MetricMap, after: MetricMap, key: string) =>
  (after[key] ?? 0) - (before[key] ?? 0)

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)] ?? 0
}

const format = (row: Combined) =>
  `${row.label.padEnd(40)} vue ${row.vueMs.toFixed(1).padStart(6)}  decode ${row.decodeMs.toFixed(1).padStart(6)}  style ${row.styleMs.toFixed(1).padStart(6)}  layout ${row.layoutMs.toFixed(1).padStart(6)}  script ${row.scriptMs.toFixed(1).padStart(6)}  task ${row.taskMs.toFixed(1).padStart(6)}  layouts ${String(row.layoutCount).padStart(3)}`

const openHarness = async (page: Page, mode: 'virtual' | 'flat' | 'text') => {
  await page.goto(`/tests/perf/harness/index.html?mode=${mode}`, { waitUntil: 'networkidle' })
  await page.waitForFunction(() => Boolean(window.__bookshelfPerf))
  await page.evaluate(async () => window.__bookshelfPerf.ready(80))
}

const run = async (
  page: Page,
  client: CDPSession,
  label: string,
  action: () => Promise<ProbeResult>,
): Promise<Combined> => {
  const before = toMap(await client.send('Performance.getMetrics'))
  const js = await action()
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      }),
  )
  const after = toMap(await client.send('Performance.getMetrics'))
  return {
    label,
    vueMs: js.vueMs,
    decodeMs: js.decodeMs,
    layoutMs: delta(before, after, 'LayoutDuration') * 1000,
    styleMs: delta(before, after, 'RecalcStyleDuration') * 1000,
    scriptMs: delta(before, after, 'ScriptDuration') * 1000,
    taskMs: delta(before, after, 'TaskDuration') * 1000,
    layoutCount: delta(before, after, 'LayoutCount'),
    styleCount: delta(before, after, 'RecalcStyleCount'),
  }
}

const summarize = (label: string, rows: Combined[]): Combined => ({
  label,
  vueMs: median(rows.map((row) => row.vueMs)),
  decodeMs: median(rows.map((row) => row.decodeMs)),
  layoutMs: median(rows.map((row) => row.layoutMs)),
  styleMs: median(rows.map((row) => row.styleMs)),
  scriptMs: median(rows.map((row) => row.scriptMs)),
  taskMs: median(rows.map((row) => row.taskMs)),
  layoutCount: median(rows.map((row) => row.layoutCount)),
  styleCount: median(rows.map((row) => row.styleCount)),
})

test.describe('bookshelf cover jank', () => {
  test('isolates Vue patch vs image decode vs layout', async ({ page }) => {
    const client = await page.context().newCDPSession(page)
    await client.send('Performance.enable')
    const lines = ['Bookshelf cover jank (Chrome CDP, milliseconds)']

    await openHarness(page, 'virtual')
    const visible = await page.evaluate(() => window.__bookshelfPerf.visibleCount())
    const photoRows: Combined[] = []
    for (let index = 0; index < 5; index += 1) {
      photoRows.push(
        await run(page, client, `virtual photo ${index}`, () =>
          page.evaluate((itemIndex) => window.__bookshelfPerf.applyPhotoCover(itemIndex), index),
        ),
      )
    }
    await page.evaluate(async () => window.__bookshelfPerf.ready(80))
    const empty = await run(page, client, 'virtual empty', () =>
      page.evaluate(() => window.__bookshelfPerf.applyEmptyCover(0)),
    )
    await page.evaluate(async () => window.__bookshelfPerf.ready(80))
    const extracting = await run(page, client, 'virtual extracting', () =>
      page.evaluate(() => window.__bookshelfPerf.setExtracting(0)),
    )
    await page.evaluate(async () => window.__bookshelfPerf.ready(80))
    const offscreen = await run(page, client, 'virtual offscreen', () =>
      page.evaluate(() => window.__bookshelfPerf.applyPhotoCover(70)),
    )
    await page.evaluate(async () => window.__bookshelfPerf.ready(80))
    await page.evaluate(async () => window.__bookshelfPerf.warmVisibleCovers(24))
    const warmed = await run(page, client, 'virtual warm+one', () =>
      page.evaluate(() => window.__bookshelfPerf.applyPhotoCover(24)),
    )

    lines.push(`virtual visible items: ${visible}`)
    lines.push(format(summarize('virtual / photo cover (visible)', photoRows)))
    lines.push(format(empty))
    lines.push(format(extracting))
    lines.push(format(offscreen))
    lines.push(format(warmed))

    await openHarness(page, 'flat')
    const flatVisible = await page.evaluate(() => window.__bookshelfPerf.visibleCount())
    const flatRows: Combined[] = []
    for (let index = 0; index < 3; index += 1) {
      flatRows.push(
        await run(page, client, `flat photo ${index}`, () =>
          page.evaluate((itemIndex) => window.__bookshelfPerf.applyPhotoCover(itemIndex), index),
        ),
      )
    }
    lines.push(`flat visible items: ${flatVisible}`)
    lines.push(format(summarize('flat / photo cover', flatRows)))

    await openHarness(page, 'text')
    const textRows: Combined[] = []
    for (let index = 0; index < 3; index += 1) {
      textRows.push(
        await run(page, client, `text photo ${index}`, () =>
          page.evaluate((itemIndex) => window.__bookshelfPerf.applyPhotoCover(itemIndex), index),
        ),
      )
    }
    lines.push(format(summarize('text / photo cover (no img)', textRows)))

    const report = lines.join('\n')
    console.log(`\n${report}\n`)

    const virtualPhoto = summarize('virtual photo', photoRows)
    expect(visible).toBeGreaterThan(0)
    expect(flatVisible).toBeGreaterThan(visible)
    expect(virtualPhoto.vueMs + virtualPhoto.decodeMs).toBeGreaterThan(0)
  })

  test('scrolling recycled rows stays under a long-task budget', async ({ page }) => {
    await openHarness(page, 'virtual')
    const scroll = await page.evaluate(() => window.__bookshelfPerf.scrollAndMeasure(12, 400))
    console.log(
      `\nvirtual scroll longtasks  count ${scroll.count}  median ${scroll.medianMs.toFixed(1)}ms  max ${scroll.maxMs.toFixed(1)}ms\n`,
    )
    expect(scroll.maxMs).toBeLessThan(50)
  })
})
