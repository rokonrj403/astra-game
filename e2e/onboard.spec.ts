import { expect, test, type Page } from '@playwright/test'

/**
 * Onboarding on a 360x740 phone: the Day 1 paw (follow it by tapping exactly where it points), the Day 2 paw, and the crew cards.
 * Each state is also saved to e2e-shots/ so a person can look.
 */
const W = 360
const H = 740
const SHOTS = process.env.ASTRA_SHOTS ?? 'e2e-shots'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    Math.random = () => 0.5
  })
  await page.route('**/DONKI-API/**', (r) => r.abort())
})

async function toBase(page: Page, mode: 'Cadet' | 'Commander' = 'Cadet') {
  await page.goto('./')
  await page.getByRole('button', { name: 'Play' }).click()
  await page.getByRole('button', { name: /Malapert Massif/ }).click()
  await page.getByRole('button', { name: 'Go' }).click()
  await page.getByRole('button', { name: new RegExp(mode) }).click()
  await expect(page.getByLabel(/^Day 1 of/)).toBeVisible()
}

/** Every word a child can see on the whole page (not only inside <main>): shown text, numbers included. */
async function visibleWords(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = []
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const el = node.parentElement
      if (!el || el.closest('[aria-hidden="true"], [hidden], .sr, script, style')) continue
      const cs = getComputedStyle(el)
      if (cs.display === 'none' || cs.visibility === 'hidden') continue
      const r = el.getBoundingClientRect()
      if (r.width === 0 || r.height === 0) continue
      out.push(...(node.textContent ?? '').trim().split(/\s+/).filter(Boolean))
    }
    return out
  })
}

/** The screen still fits the phone: no sideways scroll, nothing taller than the phone, 12 words or fewer. */
async function fits(page: Page, name: string) {
  const words = await visibleWords(page)
  expect(words.length, `${name}: ${words.length} visible words: ${words.join(' ')}`).toBeLessThanOrEqual(12)
  const size = await page.evaluate(() => ({ w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight }))
  expect(size.w, `${name} scrolls sideways`).toBeLessThanOrEqual(W)
  expect(size.h, `${name} is taller than the phone`).toBeLessThanOrEqual(H)
  await page.screenshot({ path: `${SHOTS}/onboard-${name}.png` })
}

const pawBox = async (page: Page) => {
  const paw = page.locator('[data-paw]')
  await expect(paw).toHaveCount(1)
  const b = (await paw.boundingBox())!
  expect(b.x, 'paw is on the screen').toBeGreaterThanOrEqual(0)
  expect(b.x + b.width, 'paw is on the screen').toBeLessThanOrEqual(W)
  expect(b.y + b.height, 'paw is on the screen').toBeLessThanOrEqual(H)
  return b
}
/** Tap exactly where the paw points (its middle). The paw lets taps through. */
const tapPaw = async (page: Page) => {
  const b = await pawBox(page)
  await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2)
}

/** The caption is whole, on the screen, readable, and does not sit on the paw. */
async function captionOk(page: Page, text: string) {
  const cap = page.locator('[data-pawcap]')
  await expect(cap).toHaveText(text)
  const c = (await cap.boundingBox())!
  expect(c.x, `"${text}" starts on the screen`).toBeGreaterThanOrEqual(0)
  expect(c.x + c.width, `"${text}" ends on the screen`).toBeLessThanOrEqual(W)
  expect(c.height, `"${text}" is one line`).toBeLessThan(32)
  expect(await cap.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)), 'caption text size').toBeGreaterThanOrEqual(14)
  const p = await pawBox(page)
  const apart = c.x + c.width <= p.x || p.x + p.width <= c.x || c.y + c.height <= p.y || p.y + p.height <= c.y
  expect(apart, `"${text}" is covered by the paw`).toBe(true)
}

test('Day 1: following the paw, tap by tap, plays the whole first day', async ({ page }) => {
  await toBase(page)
  await expect(page.getByRole('group', { name: /says$/ }), 'no surprise card on Day 1').toHaveCount(0)
  // The paw is still when the phone asks for less motion (this run does).
  expect(await page.locator('[data-paw]').evaluate((el) => getComputedStyle(el).animationName)).toBe('none')

  const seen: string[] = []
  for (let guard = 0; guard < 12; guard++) {
    const text = (await page.locator('[data-pawcap]').textContent()) ?? ''
    if (seen.at(-1) !== text) {
      seen.push(text)
      await captionOk(page, text)
      await fits(page, `day1-${seen.length}-${text.replace(/\W+/g, '-').toLowerCase()}`)
    }
    if (text === 'Next day') break
    await tapPaw(page) // a building opens its +/- buttons and the paw moves onto the +: the next tap gives the block
    await page.waitForTimeout(250)
    if ((await page.locator('.sc-stepper').count()) > 0) await fits(page, `day1-${seen.length}-plus`)
  }
  expect(seen.at(-1)).toBe('Next day')
  expect(seen.filter((s) => s !== 'Tap the Sun' && s !== 'Rays or calm?')).toEqual(['Power the dome', 'Short moonwalk', 'Next day'])
  if (seen.includes('Tap the Sun')) expect(seen).toEqual(['Tap the Sun', 'Power the dome', 'Rays or calm?', 'Short moonwalk', 'Next day'])
  await expect(page.locator('[data-building="shield"]')).toHaveAttribute('data-count', '1')
  await expect(page.locator('[data-building="walk"]')).toHaveAttribute('data-count', '1')

  // Next: the day plays, and in the summary the paw sits on Next (no words).
  await page.getByRole('button', { name: 'Next day' }).click()
  await page.locator('.daysummary').waitFor()
  await expect(page.locator('[data-pawcap]')).toHaveCount(0)
  const paw = await pawBox(page)
  const next = (await page.getByRole('button', { name: 'Next day' }).boundingBox())!
  expect(paw.y + paw.height / 2, 'the summary paw is on the Next button').toBeGreaterThanOrEqual(next.y)
  expect(paw.y + paw.height / 2, 'the summary paw is on the Next button').toBeLessThanOrEqual(next.y + next.height)
  await fits(page, 'day1-6-summary')
  await tapPaw(page)

  // Day 2: the first surprise card is new, so the paw is on its first choice. No words.
  await expect(page.getByLabel(/^Day 2 of/)).toBeVisible()
  await expect(page.getByRole('group', { name: /says$/ })).toBeVisible()
  await page.waitForTimeout(700) // the bubble pops in, the paw settles on it
  const onCard = await pawBox(page)
  const option = (await page.locator('.crew-bubble .optbtn').first().boundingBox())!
  const cx = onCard.x + onCard.width / 2
  const cy = onCard.y + onCard.height / 2
  expect(cx >= option.x && cx <= option.x + option.width && cy >= option.y && cy <= option.y + option.height, 'the Day 2 paw is on the first choice').toBe(true)
  await expect(page.locator('[data-pawcap]')).toHaveCount(0)
  await fits(page, 'day2-1-card')
  await tapPaw(page)
  await expect(page.locator('.crew-bubble .optbtn').first()).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('[data-paw]'), 'the moonwalk was made on Day 1, so nothing else is new').toHaveCount(0)

  // After 8 s with no tap the paw comes back with the next thing to do; a tap sends it away.
  await page.waitForTimeout(8300)
  await pawBox(page)
  await fits(page, 'day2-2-idle')
  await page.touchscreen.tap(180, 30)
  await expect(page.locator('[data-paw]')).toHaveCount(0)
})

test('tap a crew face: a small card with the face, the name, the job icon and the bar', async ({ page }) => {
  await toBase(page)
  await page.getByRole('button', { name: 'Skip tour' }).click()
  await expect(page.locator('[data-paw]')).toHaveCount(0)

  for (const [id, name, job] of [
    ['leo', 'Leo', 'Air'],
    ['kofi', 'Kofi', 'Power'],
    ['safia', 'Safia', 'Plants'],
    ['mei', 'Mei', 'Radio'],
  ] as const) {
    const face = (await page.locator(`.sc-crew[data-crew="${id}"] image`).boundingBox())!
    await page.touchscreen.tap(face.x + face.width / 2, face.y + face.height / 2)
    const card = page.locator('[data-crew-card]')
    await expect(card).toHaveCount(1)
    await expect(card).toHaveAttribute('data-crew-card', id)
    await expect(card.locator('.cc-name')).toHaveText(name)
    await expect(card.locator('.cc-job')).toHaveText(job)
    await expect(card.locator('img')).toHaveJSProperty('complete', true)
    expect(await card.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth), `${name}'s face loads`).toBeGreaterThan(0)
    const c = (await card.boundingBox())!
    expect(c.x, `${name}'s card is on the screen`).toBeGreaterThanOrEqual(0)
    expect(c.x + c.width, `${name}'s card is on the screen`).toBeLessThanOrEqual(W)
    expect(c.y, `${name}'s card is on the screen`).toBeGreaterThanOrEqual(0)
    const overFace = c.x < face.x + face.width && c.x + c.width > face.x && c.y < face.y + face.height && c.y + c.height > face.y
    expect(overFace, `${name}'s card covers the face that was tapped`).toBe(false)
    for (const el of await card.locator('.cc-name, .cc-job').all()) expect(await el.evaluate((n) => parseFloat(getComputedStyle(n).fontSize))).toBeGreaterThanOrEqual(14)
    await fits(page, `crew-${id}`)
  }
  // Cadet has no food bar, so Safia's card has no fill; the others show theirs.
  await page.touchscreen.tap(180, 30)
  await expect(page.locator('[data-crew-card]')).toHaveCount(0)
})

test('a crew card never blocks the game: the building under the face still opens, and the card goes away', async ({ page }) => {
  await toBase(page, 'Commander')
  await page.getByRole('button', { name: 'Skip tour' }).click()
  const leo = (await page.locator('.sc-crew[data-crew="leo"] image').boundingBox())!
  await page.touchscreen.tap(leo.x + leo.width / 2, leo.y + leo.height / 2)
  await expect(page.locator('[data-crew-card="leo"]')).toBeVisible()
  await expect(page.locator('[data-crew-card="leo"] .cc-segs i')).toHaveCount(10)
  await expect(page.locator('.sc-stepper[data-for="shield"]'), 'Leo stands in the dome: the dome is chosen too').toHaveCount(1)
  await page.getByRole('button', { name: 'More blocks, shield' }).click() // the card is over the scene but lets the tap through
  await expect(page.locator('[data-building="shield"]')).toHaveAttribute('data-count', '1')
  await expect(page.locator('[data-crew-card]')).toHaveCount(0)
  // Commander has the food bar: Safia's card shows it.
  const safia = (await page.locator('.sc-crew[data-crew="safia"] image').boundingBox())!
  await page.touchscreen.tap(safia.x + safia.width / 2, safia.y + safia.height / 2)
  await expect(page.locator('[data-crew-card="safia"] .cc-segs i')).toHaveCount(10)
  await page.waitForTimeout(4300)
  await expect(page.locator('[data-crew-card]'), 'the card leaves by itself').toHaveCount(0)
})
