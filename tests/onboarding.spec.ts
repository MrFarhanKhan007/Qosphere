import { test, expect, type Page } from '@playwright/test'
import type {} from '@vercel/analytics/react'
import type {} from '@vercel/speed-insights/react'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const tour = (page: Page) => page.getByRole('dialog', { name: 'QosBot tutorial' })
const welcome = (page: Page) => page.getByRole('dialog', { name: 'Welcome to Qosphere' })
const next = (page: Page) => button(page, 'Next').click()

test.afterEach(async ({ page }) => {
  expect((await page.pageErrors()).map((e) => e.message)).toEqual([])
})

test('Vercel metrics load once on HTTPS and count only actual page transitions', async ({ page }) => {
  const sdk = page.locator('script[data-sdkn="@vercel/speed-insights/react"]')
  const analytics = page.locator('script[data-sdkn="@vercel/analytics/react"]')
  const views = () =>
    page.evaluate(() => window.vaq?.filter(([key]) => key === 'pageview').map(([, data]) => data))
  await page.goto('/')
  await expect(welcome(page)).toBeVisible()
  await expect(sdk).toHaveCount(0)
  await expect(analytics).toHaveCount(0)

  // Serve the production bundle under an HTTPS origin without sending real metrics.
  await page.route('https://lab.example/**', async (route) => {
    const { pathname } = new URL(route.request().url())
    if (pathname === '/_vercel/speed-insights/script.js' || pathname === '/_vercel/insights/script.js') {
      await route.fulfill({ contentType: 'application/javascript', body: '' })
    } else {
      await route.fulfill({ response: await page.request.get(pathname) })
    }
  })
  await page.goto('https://lab.example/?private=123#lab')
  await expect(sdk).toHaveCount(1)
  await expect(analytics).toHaveAttribute('data-disable-auto-track', '1')
  const lab = { path: '/', route: '/' }
  expect(await views()).toEqual([lab])
  const view = await page.evaluate(() => {
    const hook = window.vaq?.find(([key]) => key === 'beforeSend')?.[1]
    if (typeof hook !== 'function') throw new Error('Missing Analytics URL filter')
    return hook({ type: 'pageview', url: location.href })
  })
  expect(view).toEqual({ type: 'pageview', url: 'https://lab.example/' })
  const event = await page.evaluate(() => {
    const hook = window.siq?.find(([key]) => key === 'beforeSend')?.[1]
    return hook?.({ type: 'vital', url: location.href })
  })
  expect(event).toEqual({ type: 'vital', url: 'https://lab.example/' })
  await button(page, 'Skip tutorial').click()
  await button(page, 'Start tutorial').click()
  await button(page, 'Yes, start tutorial').click()
  await expect(welcome(page)).toBeVisible()
  await expect(sdk).toHaveCount(1)
  await expect(analytics).toHaveCount(1)
  await button(page, 'Skip tutorial').click()
  await button(page, 'Menu').click()
  await page.getByRole('link', { name: 'QoS Theory' }).click()
  await page.getByRole('link', { name: 'Back to lab' }).click()
  await expect.poll(views).toEqual([lab, { path: '/theory', route: '/theory' }, lab])
})

async function checkSpotlight(page: Page) {
  const frame = page.locator('.tour-frame')
  await expect(frame).toHaveCount(1)
  const box = await frame.boundingBox()
  const card = await tour(page).boundingBox()
  const size = page.viewportSize()!
  expect(box).toBeTruthy()
  expect(card).toBeTruthy()
  for (const r of [box!, card!]) {
    expect(r.width).toBeGreaterThan(10)
    expect(r.height).toBeGreaterThan(10)
    expect(r.x).toBeGreaterThanOrEqual(0)
    expect(r.y).toBeGreaterThanOrEqual(0)
    expect(r.x + r.width).toBeLessThanOrEqual(size.width + 1)
    expect(r.y + r.height).toBeLessThanOrEqual(size.height + 1)
  }
  expect(
    box!.x + box!.width <= card!.x ||
      card!.x + card!.width <= box!.x ||
      box!.y + box!.height <= card!.y ||
      card!.y + card!.height <= box!.y,
  ).toBe(true)
}

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
  { width: 701, height: 386 },
]) {
  test(`first visit: spotlight follows real voice packet through priority queue at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport)
    await page.goto('/')
    await expect(welcome(page)).toContainText('Quality of Service (QoS)')
    await expect(welcome(page)).toContainText('I’m QosBot')
    await expect(page.locator('.tour-frame')).toHaveCount(0)
    await button(page, 'Start first lab').click()
    await expect(tour(page)).toContainText('1 of 23')
    for (let i = 0; i < 3; i++) {
      await checkSpotlight(page)
      await next(page)
    }
    await expect(button(page, 'Next')).toHaveCount(0)
    await checkSpotlight(page)
    const qos = page.getByRole('switch', { name: 'Enable QoS' })
    await expect(qos).not.toBeChecked()
    await qos.click()
    await expect(page.locator('.master button')).toHaveAttribute('aria-checked', 'true')
    await expect(tour(page)).toContainText('DSCP')
    await next(page)
    for (const name of ['Queueing', 'Scheduling']) {
      await checkSpotlight(page)
      await button(page, name).click()
      await checkSpotlight(page)
      await next(page)
    }
    for (const text of ['Policing', 'Shaping']) {
      await expect(tour(page)).toContainText(text)
      await checkSpotlight(page)
      await next(page)
    }
    await checkSpotlight(page)
    await button(page, 'Step').click()
    await expect(button(page, 'Next for #1')).toBeEnabled()
    await checkSpotlight(page)
    await button(page, 'Next for #1').click()
    for (const stage of ['Ingress', 'Classify', 'Mark', 'Forward', 'Queue', 'Schedule', 'Egress']) {
      await expect(page.locator('.pipeline .current')).toContainText(stage)
      if (stage === 'Queue') await expect(page.locator('.pipeline .current')).toContainText('Q0')
      await checkSpotlight(page)
      await next(page)
    }
    await expect(page.locator('.guide-status')).toContainText('Delivered')
    for (const text of ['Packet delivered!', 'Look inside DUT2']) {
      await expect(tour(page)).toContainText(text)
      await checkSpotlight(page)
      await next(page)
    }
    await checkSpotlight(page)
    await button(page, 'Finish').click()
    await expect(tour(page)).toHaveCount(0)
    await expect(button(page, 'Resume')).toBeVisible()
    await page.reload()
    await expect(button(page, 'Run')).toBeVisible()
    await expect(tour(page)).toHaveCount(0)
  })
}

test('skip persists, cancel does nothing and replay preserves draft and trace', async ({ page }) => {
  await page.goto('/')
  await button(page, 'Skip tutorial').click()
  await page.reload()
  await button(page, 'Step').click()
  await button(page, 'Next for #1').click()
  await page.getByRole('switch', { name: 'Ingress policer' }).click()
  await button(page, 'Start tutorial').click()
  await button(page, 'No, stay here').click()
  await expect(tour(page)).toHaveCount(0)
  await button(page, 'Start tutorial').click()
  await button(page, 'Yes, start tutorial').click()
  await expect(welcome(page)).toBeVisible()
  await button(page, 'Start first lab').click()
  await next(page)
  await page.keyboard.press('Escape')
  await expect(tour(page)).toHaveCount(0)
  await expect(page.getByRole('switch', { name: 'Ingress policer' })).toBeChecked()
  await expect(page.locator('.explanation')).toContainText('Ingress:')
  await expect(button(page, 'Restart with draft')).toBeVisible()
  await button(page, 'Menu').click()
  await button(page, 'Replay tutorial').click()
  await button(page, 'Yes, start tutorial').click()
  await expect(welcome(page)).toBeVisible()
  await button(page, 'Skip tutorial').click()
  await expect(button(page, 'Resume')).toBeVisible()
})

for (const operation of ['read', 'write']) {
  test(`blocked preference ${operation} does not prevent opening or leaving the tutorial`, async ({
    page,
  }) => {
    await page.addInitScript((op) => {
      if (op === 'read') {
        Object.defineProperty(window, 'localStorage', {
          get() {
            throw new DOMException('Blocked', 'SecurityError')
          },
        })
      } else {
        Storage.prototype.setItem = () => {
          throw new DOMException('Full', 'QuotaExceededError')
        }
      }
    }, operation)
    await page.goto('/')
    await expect(welcome(page)).toBeVisible()
    await button(page, 'Skip tutorial').click()
    await button(page, 'Toggle theme').click()
    await expect(page.locator('.app')).toHaveClass(/dark/)
    await button(page, 'Step').click()
    await expect(button(page, 'Next for #1')).toBeEnabled()
  })
}

test('resource pages navigate, link to the author and return to the current lab', async ({ page }) => {
  await page.goto('/')
  await button(page, 'Skip tutorial').click()
  await page.getByRole('switch', { name: 'Egress shaper' }).click()
  await button(page, 'Menu').click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('navigation')).toHaveCount(0)
  await button(page, 'Menu').click()
  for (const name of [
    'QoS Theory',
    'Experiment Guide',
    'QoS Glossary',
    'Help & Shortcuts',
    'About the Author',
  ]) {
    await page.getByRole('link', { name, exact: true }).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name)
  }
  await expect(page.getByRole('heading', { name: 'Farhan Khan' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'LinkedIn' })).toHaveAttribute(
    'href',
    'https://www.linkedin.com/in/mrfarhankhan007/',
  )
  await expect(page.getByRole('link', { name: 'GitHub' })).toHaveAttribute(
    'href',
    'https://github.com/MrFarhanKhan007',
  )
  await page.getByRole('link', { name: 'Back to lab' }).click()
  await expect(page.getByRole('switch', { name: 'Egress shaper' })).toBeChecked()
})
