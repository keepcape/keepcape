import { expect, test } from '@playwright/test'

import './harness/page-turn/pageTurnFlickerApi'

const openHarness = async (page: import('@playwright/test').Page) => {
  await page.goto('/tests/e2e/harness/page-turn/index.html', { waitUntil: 'networkidle' })
  await page.waitForFunction(() => Boolean(window.__pageTurnFlicker))
  await page.evaluate(() => window.__pageTurnFlicker.ready())
}

test.describe('page-turn direction flicker', () => {
  test('LTR and RTL stay still after a direction switch, and the first swipe does not jump', async ({
    page,
  }) => {
    await openHarness(page)
    await page.evaluate(() => window.__pageTurnFlicker.goToPage(3))

    const beforeLtr = await page.evaluate(() => window.__pageTurnFlicker.sampleSwipe(-40))
    expect(beforeLtr.maxJump, `fresh LTR swipe jumped ${beforeLtr.maxJump}px`).toBeLessThan(24)

    await page.evaluate(() => window.__pageTurnFlicker.setDirection('rtl'))
    const afterRtlIdle = await page.evaluate(() => window.__pageTurnFlicker.sampleIdle(24))
    expect(afterRtlIdle.maxJump, `idle after LTR→RTL jumped ${afterRtlIdle.maxJump}px`).toBeLessThan(8)

    const afterRtlSwipe = await page.evaluate(() => window.__pageTurnFlicker.sampleSwipe(40))
    expect(afterRtlSwipe.maxJump, `first RTL swipe after switch jumped ${afterRtlSwipe.maxJump}px`).toBeLessThan(24)

    await page.evaluate(() => window.__pageTurnFlicker.setDirection('ltr'))
    const afterLtrIdle = await page.evaluate(() => window.__pageTurnFlicker.sampleIdle(24))
    expect(afterLtrIdle.maxJump, `idle after RTL→LTR jumped ${afterLtrIdle.maxJump}px`).toBeLessThan(8)

    const afterLtrSwipe = await page.evaluate(() => window.__pageTurnFlicker.sampleSwipe(-40))
    expect(afterLtrSwipe.maxJump, `first LTR swipe after switch jumped ${afterLtrSwipe.maxJump}px`).toBeLessThan(24)
  })
})
