import { test, expect, type Page } from '@playwright/test'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const toggle = (page: Page, name: string) => page.getByRole('switch', { name, exact: true })
const run = async (page: Page) => {
  await page.getByLabel('Playback speed').selectOption('50')
  await button(page, 'Run').click()
  await expect(button(page, 'Replay')).toBeVisible()
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await button(page, 'Skip tutorial').click()
  await expect(button(page, 'Run')).toBeVisible()
})

test.afterEach(async ({ page }) => {
  expect((await page.pageErrors()).map((error) => error.message)).toEqual([])
})

test('Guided holds co-timed decisions, follows the packet to delivery and switches to continuous playback', async ({
  page,
}) => {
  const speed = page.getByLabel('Playback speed')
  await expect(speed).toHaveValue('guided')
  await page.clock.install()
  await page.clock.pauseAt(new Date(Date.now() + 2000))
  await button(page, 'Run').click()
  await expect
    .poll(async () => Number(await page.getByLabel('Timeline').getAttribute('max')))
    .toBeGreaterThan(1)
  const detail = page.locator('.explanation')
  await page.clock.runFor(100)
  await expect(detail).toContainText('#1 · RTP Voice')
  await expect(detail).toContainText('Generate:')
  await page.clock.runFor(1750)
  await expect(detail).toContainText('Generate:')
  await page.clock.runFor(350)
  await expect(detail).toContainText('Ingress:')
  await page.clock.runFor(900)
  await expect(page.locator('.flying.pinned')).toHaveText('#1')
  await button(page, 'Pause').click()
  const paused = await page.locator('time').innerText()
  await page.clock.runFor(3000)
  await expect(page.locator('time')).toHaveText(paused)
  await button(page, 'Resume').click()
  await page.clock.runFor(1100)
  await expect(detail).toContainText('Classify:')
  for (const stage of ['Route', 'Queue', 'Schedule', 'Transmit', 'Receive']) {
    await page.clock.runFor(2050)
    await expect(detail).toContainText('#1 · RTP Voice')
    await expect(detail).toContainText(`${stage}:`)
  }
  await page.clock.runFor(2050)
  await expect(detail).not.toContainText('#1 · RTP Voice')
  await expect(detail).toContainText('Generate:')
  await speed.selectOption('50')
  await page.clock.runFor(250)
  await expect(button(page, 'Replay')).toBeVisible()
  await expect(page.locator('.summary')).toContainText('4,313')
  await expect(page.locator('.summary')).toContainText('937')
})

test('Guided keeps voice visible from DUT1 through the shaper to DUT3 alongside video', async ({ page }) => {
  await button(page, 'Remove Bulk TCP').click()
  await button(page, 'RTP Video').click()
  await button(page, 'Add to Flow 2').click()
  await toggle(page, 'Egress shaper').click()
  await page.clock.install()
  await page.clock.pauseAt(new Date(Date.now() + 2000))
  await button(page, 'Run').click()
  const marker = page.locator('.device-packet')
  await expect(marker).toHaveText('#1 · Generate')
  await expect(page.locator('.guide-status')).toContainText('RTP Voice')
  await page.clock.runFor(2300)
  const moving = page.locator('.flying.guided-packet')
  await expect(moving).toHaveText('#1')
  const start = await moving.boundingBox()
  await page.clock.runFor(900)
  expect((await moving.boundingBox())!.x).toBeGreaterThan(start!.x)
  await page.clock.runFor(1100)
  for (const stage of ['Classify', 'Mark', 'Route', 'Queue', 'Shape', 'Schedule']) {
    await expect(page.locator('.station').nth(1).locator('.device-packet')).toHaveText(`#1 · ${stage}`)
    await expect(page.locator('.guide-status')).toContainText(stage)
    await page.clock.runFor(2050)
  }
  await expect(page.locator('.station').nth(1).locator('.flying')).toHaveText('#1')
  await page.clock.runFor(2050)
  await expect(page.locator('.station').nth(2).locator('.device-packet')).toHaveText('#1 · Delivered')
  await page.getByLabel('Playback speed').selectOption('50')
  await page.clock.runFor(500)
  await expect(button(page, 'Replay')).toBeVisible()
  await button(page, 'Statistics').click()
  const total = await page.getByRole('row').filter({ hasText: 'Total' }).getByRole('cell').allTextContents()
  expect(total[1]).toBe('4000')
  expect(Number(total[2]) + Number(total[3])).toBe(4000)
})

test('default comparison: worker, counters, playback and per-flow statistics agree', async ({ page }) => {
  await run(page)
  await expect(page.locator('.summary')).toContainText('4,313')
  await expect(page.locator('.summary')).toContainText('937')
  await page.getByTitle('Run prepared comparison').click()
  await expect(page.getByText(/Same traffic schedule.*Both runs drained/)).toBeVisible()
  const voice = page.getByRole('row').filter({ hasText: '1. Flow 1' })
  await expect(voice).toHaveCount(2)
  expect((await voice.first().getByRole('cell').allTextContents()).slice(1, 5)).toEqual([
    '250',
    '223',
    '27',
    '10.80%',
  ])
  expect((await voice.last().getByRole('cell').allTextContents()).slice(1, 5)).toEqual([
    '250',
    '250',
    '0',
    '0.00%',
  ])
  await expect(page.locator('.summary')).toContainText('4,339')
  await button(page, 'Replay').click()
  await expect(button(page, 'Replay')).toBeVisible()
  await expect(page.locator('.summary')).toContainText('911')
})

test('step a marked packet, inspect its queue, then seek back without losing its history', async ({
  page,
}) => {
  await button(page, 'Voice DSCP 46 Q0').click()
  await page.getByLabel('Ingress DSCP').selectOption('34')
  await button(page, 'Done').click()
  await button(page, 'Step').click()
  const next = button(page, 'Next for #1')
  for (const stage of ['Ingress', 'Classify', 'Mark', 'Forward', 'Queue']) {
    await next.click()
    await expect(page.locator('.pipeline .current')).toContainText(stage)
  }
  await button(page, 'Queues').click()
  await button(page, '#1').click()
  const details = page.getByRole('dialog')
  await expect(details).toContainText('DSCP EF (46) → AF41 (34)')
  await expect(details).toContainText('TTL 64 → 63')
  await expect(details).not.toContainText('Delivered')
  await button(page, 'Done').click()
  await next.click()
  await expect(button(page, '#1')).toHaveCount(0)
  await button(page, 'Prev').click()
  await expect(button(page, '#1')).toBeVisible()
  await button(page, 'Events').click()
  await page.getByLabel('Filter events').fill('#1')
  await expect(page.locator('.event')).toHaveCount(6)
})

test('three-flow playlist repeats twice with mixed traffic, custom reuse and both conditioners', async ({
  page,
}) => {
  await page.getByLabel('Experiment').selectOption({ label: 'New playlist' })
  await expect(button(page, 'Playlist')).toHaveAttribute('aria-pressed', 'true')
  await button(page, 'Add flow').click()
  await button(page, 'Add flow').click()
  await expect(button(page, 'Add flow')).toBeDisabled()
  await button(page, 'Custom').click()
  await button(page, 'Add to Flow 2').click()
  await button(page, 'Custom 1').click()
  await button(page, 'Add to Flow 3').click()
  await button(page, 'BGP Keepalive').click()
  await button(page, 'Add to Flow 3').click()
  await page.getByRole('combobox', { name: 'Playback', exact: true }).selectOption('Repeat')
  await toggle(page, 'Ingress policer').click()
  await toggle(page, 'Egress shaper').click()
  await run(page)
  await expect(page.locator('time')).toHaveText('30.000 s')
  await expect(page.locator('.summary')).toContainText('2,502')
  await button(page, 'Events').click()
  await page.getByLabel('Filter events').fill('#1')
  await expect(page.locator('.event').filter({ hasText: 'Police' })).toHaveCount(1)
  await expect(page.locator('.event').filter({ hasText: 'Shape' })).toHaveCount(1)
})

test('editing an active policy leaves the original trace frozen for comparison', async ({ page }) => {
  await run(page)
  await toggle(page, 'Ingress policer').click()
  await expect(button(page, 'Restart with draft')).toBeVisible()
  await expect(page.locator('.summary')).toContainText('937')
  await page.getByTitle('Compare draft').click()
  await expect(page.getByText(/Both runs drained/)).toBeVisible()
  await expect(page.locator('.inspector')).toContainText('Policer:')
  await expect(page.locator('.inspector')).toContainText('Tail drop: 937')
})

test('invalid queue thresholds block a run; a corrected RED policy works with DRR', async ({ page }) => {
  await button(page, 'Queueing').click()
  const bulk = page.locator('.rightpanel .card').filter({ hasText: 'Q1' })
  await bulk.click()
  await page.getByLabel('Admission').selectOption('RED')
  await page.getByLabel('Limit (packets)').fill('32')
  await button(page, 'Done').click()
  await button(page, 'Run').click()
  await expect(page.locator('.banner')).toContainText('min < max <= limit')
  await bulk.click()
  await page.getByLabel('Limit (packets)').fill('64')
  await button(page, 'Done').click()
  await button(page, 'Scheduling').click()
  await page.getByRole('combobox', { name: 'Scheduler', exact: true }).selectOption('DRR')
  await run(page)
  await button(page, 'Statistics').click()
  await expect(page.locator('.inspector')).toContainText('DRR')
  await expect(page.locator('.inspector')).toContainText('RED early:')
})

test('custom cap, local save, export, invalid import and restored settings', async ({ page }) => {
  await expect(page).toHaveTitle('Qosphere | QoS Lab')
  await expect(page.locator('.brand')).toHaveText('Qosphere')
  for (let n = 0; n < 5; n++) {
    await button(page, 'Custom').click()
    await button(page, 'Done').click()
  }
  await expect(button(page, 'Custom')).toBeDisabled()
  await toggle(page, 'Egress shaper').click()
  await button(page, 'Scenario files').click()
  await button(page, 'Save locally').click()
  await expect(page.getByText('Saved locally.')).toBeVisible()
  const downloaded = page.waitForEvent('download')
  await button(page, 'Export JSON').click()
  const file = await downloaded
  expect(file.suggestedFilename()).toBe('Qosphere.json')
  await button(page, 'New playlist').click()
  await expect(toggle(page, 'Egress shaper')).not.toBeChecked()
  await button(page, 'Scenario files').click()
  await page.getByLabel('Import JSON').setInputFiles({
    name: 'invalid.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{"version":99}'),
  })
  await expect(page.getByRole('status')).toContainText('version')
  await page.getByLabel('Import JSON').setInputFiles(await file.path())
  await expect(toggle(page, 'Egress shaper')).toBeChecked()
  await page.reload()
  await button(page, 'Scenario files').click()
  await button(page, 'Load saved').click()
  await expect(toggle(page, 'Egress shaper')).toBeChecked()
  await expect(button(page, 'Custom')).toBeDisabled()
})

test('pause, change speed and stop a looping run without discarding in-flight traffic', async ({ page }) => {
  await page.getByRole('combobox', { name: 'Playback', exact: true }).selectOption('Loop')
  await page.getByLabel('Playback speed').selectOption('1')
  await button(page, 'Run').click()
  await expect
    .poll(async () => Number.parseFloat(await page.locator('time').innerText()))
    .toBeGreaterThan(0.1)
  await button(page, 'Pause').click()
  const frozen = await page.locator('time').innerText()
  await page.getByLabel('Playback speed').selectOption('10')
  await expect(page.locator('time')).toHaveText(frozen)
  await button(page, 'Stop').click()
  await expect(button(page, 'Replay')).toBeVisible()
  await button(page, 'Statistics').click()
  const row = await page.getByRole('row').filter({ hasText: 'Total' }).getByRole('cell').allTextContents()
  expect(Number(row[1])).toBeGreaterThan(0)
  expect(Number(row[1])).toBe(Number(row[2]) + Number(row[3]))
  expect(row[4]).toMatch(/%$/)
})

test('repeat count stays editable while clearing and typing a multi-digit value', async ({ page }) => {
  await page.getByLabel('Experiment').selectOption({ label: 'New playlist' })
  const playback = page.getByRole('combobox', { name: 'Playback', exact: true })
  await playback.selectOption('Repeat')
  const passes = page.getByLabel('Total passes')
  await passes.clear()
  await expect(passes).toBeVisible()
  await passes.pressSequentially('12')
  await expect(passes).toHaveValue('12')
  await run(page)
  await button(page, 'Statistics').click()
  await expect(page.getByRole('row').filter({ hasText: 'Total' }).getByRole('cell').nth(1)).toHaveText('3000')
})

test('an unavailable worker returns to Run and allows retry without a reload', async ({ page }) => {
  await page.route('**/assets/runner-*.js', (route) => route.abort(), { times: 1 })
  await button(page, 'Run').click()
  await expect(page.locator('.banner')).toContainText('Retry')
  await expect(button(page, 'Run')).toBeEnabled()
  await run(page)
  await expect(page.locator('.banner')).toHaveCount(0)
  await expect(page.locator('.summary')).toContainText('4,313')
})

test('stopping between simultaneous generators preserves the exact packet count for comparison', async ({
  page,
}) => {
  await page.getByLabel('Playback speed').selectOption('10')
  await button(page, 'Step').click()
  await expect(button(page, 'Next for #1')).toBeEnabled()
  await button(page, 'Stop').click()
  await expect(button(page, 'Replay')).toBeVisible()
  await page.getByTitle('Run prepared comparison').click()
  await expect(page.getByText(/Same traffic schedule.*Both runs drained/)).toBeVisible()
  for (const row of await page.getByRole('row').filter({ hasText: 'Total' }).all()) {
    expect((await row.getByRole('cell').allTextContents()).slice(1, 4)).toEqual(['1', '1', '0'])
  }
})

test('theme survives reload and both side panels work on a narrow screen', async ({ page }) => {
  const icon = page.locator('.brand img')
  const favicon = await page.locator('link[rel="icon"]').evaluate((link: HTMLLinkElement) => link.href)
  await expect(icon).toHaveJSProperty('src', favicon)
  await icon.evaluate((image: HTMLImageElement) => image.decode())
  await button(page, 'Toggle theme').click()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload()
  await expect(page.locator('.app')).toHaveClass(/dark/)
  await expect(icon).toBeVisible()
  await button(page, 'Open traffic').click()
  await expect(button(page, 'Add flow')).toBeVisible()
  await button(page, 'Collapse traffic').click()
  await button(page, 'Open policy').click()
  await toggle(page, 'Enable QoS').click()
  await button(page, 'Collapse policy').click()
  await button(page, 'Toggle inspector').click()
  await expect(page.locator('.pipeline')).toHaveCount(0)
  await button(page, 'Toggle inspector').click()
  await expect(page.locator('.pipeline')).toBeVisible()
  await expect(page.locator('.node')).toHaveCount(3)
})

test('the README ECN exercise marks one packet and drops seven at the hard byte limit', async ({ page }) => {
  await page.getByLabel('Experiment').selectOption({ label: 'New playlist' })
  await button(page, 'Remove RTP Voice').click()
  await button(page, 'Bulk TCP').click()
  await button(page, 'Add to Flow 1').click()
  await button(page, 'Edit Flow 1').click()
  await page.getByLabel('Duration (seconds)').fill('0.01')
  await button(page, 'Done').click()
  await page.locator('.member .plain').click()
  await page.getByLabel('ECN (0–3)').fill('2')
  await button(page, 'Done').click()
  await button(page, '10 Mbps').click()
  await page.getByLabel('Egress Mbps').fill('1')
  await button(page, 'Done').click()
  await button(page, 'Queueing').click()
  await page.locator('.rightpanel .card').filter({ hasText: 'Q1' }).click()
  await page.getByLabel('Dedicated FIFO').selectOption('bytes')
  await page.getByLabel('Limit (bytes)').fill('3000')
  await page.getByLabel('Admission').selectOption('RED')
  await page.getByLabel('Average depth weight').fill('1')
  await page.getByRole('spinbutton', { name: 'min', exact: true }).fill('0')
  await page.getByRole('spinbutton', { name: 'max', exact: true }).fill('3000')
  await page.getByLabel('Max P (%)').fill('100')
  await toggle(page, 'ECN').click()
  await button(page, 'Done').click()
  await run(page)
  await button(page, 'Statistics').click()
  const row = await page.getByRole('row').filter({ hasText: 'Total' }).getByRole('cell').allTextContents()
  expect(row.slice(1, 4)).toEqual(['10', '3', '7'])
  expect(row.at(-1)).toBe('1')
  await expect(page.locator('.inspector')).toContainText('Tail drop: 7')
})

test('first-match rule order changes queue assignment and deleting a rule restores the original', async ({
  page,
}) => {
  await button(page, 'Add class').click()
  await page.getByLabel('Class name').fill('Override')
  await page.getByLabel('Value', { exact: true }).fill('46')
  await page.getByLabel('Queue assignment').selectOption('1')
  await button(page, 'Move up').click()
  await button(page, 'Done').click()
  await run(page)
  await button(page, 'Statistics').click()
  const row = page.getByRole('row').filter({ hasText: 'Class 1: Override' })
  await expect(row.getByRole('cell').nth(1)).toHaveText('250')
  await expect(page.getByRole('row').filter({ hasText: 'Queue 0' }).getByRole('cell').nth(1)).toHaveText('0')
  await page.locator('.rightpanel .card').filter({ hasText: 'Override' }).click()
  await button(page, 'Delete').click()
  await button(page, 'Restart with draft').click()
  await expect(button(page, 'Replay')).toBeVisible()
  await expect(page.getByRole('row').filter({ hasText: 'Queue 0' }).getByRole('cell').nth(1)).toHaveText(
    '250',
  )
})
