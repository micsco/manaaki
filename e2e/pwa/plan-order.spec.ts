import { expect, type Page, test } from "@playwright/test"

test.use({ serviceWorkers: "block", timezoneId: "Europe/London" })

const thursday = "2026-12-31"
const friday = "2027-01-01"
type Entry = { id: number; date: string; endDate: string | null; position: number; title: string }
type Change = { date: string; endDate: string | null; entryIds: number[] }

async function servePlan(page: Page) {
  const saved: Change[][] = []
  let entries: Entry[] = [
    { id: 1, date: thursday, endDate: null, position: 0, title: "Soup" },
    { id: 2, date: thursday, endDate: null, position: 1, title: "Pie" },
    { id: 3, date: "2026-12-28", endDate: "2027-01-03", position: 0, title: "Curry" },
  ]
  await page.clock.install({ time: new Date(`${thursday}T09:00:00Z`) })
  await page.route("https://api.open-meteo.com/**", route => route.abort())
  await page.route("**/api/households/preferences", route =>
    route.fulfill({ json: { firstDayOfWeek: 1 } })
  )
  await page.route("**/api/households/mealplans?*", route =>
    route.fulfill({
      json: { items: entries.map(entry => ({ ...entry, entryType: "dinner" })), total_pages: 1 },
    })
  )
  await page.route("**/api/households/mealplans/reorder", async route => {
    const changes = route.request().postDataJSON() as Change[]
    saved.push(changes)
    entries = entries.map(entry => {
      const change = changes.find(({ entryIds }) => entryIds.includes(entry.id))
      if (!change) return entry
      const { date, endDate, entryIds } = change
      return { ...entry, date, endDate, position: entryIds.indexOf(entry.id) }
    })
    await route.fulfill({ status: 204 })
  })
  await page.goto("/plan")
  await expect(page.getByRole("heading", { name: "Curry" })).toBeVisible()
  return saved
}

const section = (page: Page, name: string | RegExp) => page.getByRole("region", { name })
const mealsIn = (page: Page, name: string | RegExp) =>
  section(page, name).getByRole("heading", { level: 3 })

async function drag(page: Page, meal: string, target: { x: number; y: number }) {
  const handle = page.getByRole("button", { name: `Move ${meal}` })
  await handle.scrollIntoViewIfNeeded()
  const box = (await handle.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 12, { steps: 3 })
  await page.mouse.move(target.x, target.y, { steps: 12 })
  await page.mouse.move(target.x, target.y + 1)
}

test("drags a meal for any day onto a day", async ({ page }, info) => {
  const saved = await servePlan(page)
  await expect(mealsIn(page, "Sometime this week")).toHaveText(["Curry"])
  await page.screenshot({ path: info.outputPath("plan.png"), fullPage: true })

  const soup = (await page.getByRole("heading", { name: "Soup" }).boundingBox())!
  await drag(page, "Curry", { x: soup.x + 40, y: soup.y + 10 })
  await page.screenshot({ path: info.outputPath("dragging.png") })
  await page.mouse.up()
  await expect(mealsIn(page, /31 December/)).toHaveCount(3)
  await expect(mealsIn(page, "Sometime this week")).toHaveCount(0)
  expect(saved).toHaveLength(1)
  expect(saved[0]).toContainEqual({ date: "2026-12-28", endDate: "2027-01-03", entryIds: [] })

  await page.reload()
  await expect(mealsIn(page, /31 December/)).toHaveCount(3)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test("moves meals with the keyboard and can cancel", async ({ page }) => {
  const saved = await servePlan(page)
  const soup = page.getByRole("button", { name: "Move Soup" })
  const announcement = page.locator('[id^="DndLiveRegion"]')
  const pickUp = async () => {
    await expect(soup).toBeEnabled()
    await soup.focus()
    await page.keyboard.press("Space")
    await expect(announcement).toHaveText(/^Soup is over /)
  }
  const moveDownTo = (place: RegExp) =>
    expect(async () => {
      await page.keyboard.press("ArrowDown")
      await expect(announcement).toHaveText(place, { timeout: 3000 })
    }).toPass()

  await pickUp()
  await moveDownTo(/position 2 of 2/)
  await page.keyboard.press("Escape")
  await expect(announcement).toHaveText(/^Move cancelled/)
  await expect(mealsIn(page, /31 December/)).toHaveText(["Soup", "Pie"])
  expect(saved).toHaveLength(0)

  await pickUp()
  await moveDownTo(/position 2 of 2/)
  await page.keyboard.press("Space")
  await expect(mealsIn(page, /31 December/)).toHaveText(["Pie", "Soup"])
  await expect.poll(() => saved).toEqual([[{ date: thursday, endDate: null, entryIds: [2, 1] }]])

  await pickUp()
  await moveDownTo(/1 January/)
  await page.keyboard.press("Space")
  await expect(mealsIn(page, /1 January/)).toHaveText(["Soup"])
  await expect(soup).toBeFocused()
})

test("drags a meal to an empty day", async ({ page }) => {
  const saved = await servePlan(page)
  await page.getByRole("button", { name: /^Add meal for .*1 January/ }).scrollIntoViewIfNeeded()
  const empty = (await page
    .getByRole("button", { name: /^Add meal for .*1 January/ })
    .boundingBox())!
  const handle = page.getByRole("button", { name: "Move Pie" })
  await expect(handle).toBeInViewport()
  await drag(page, "Pie", { x: empty.x + 40, y: empty.y - 4 })
  await page.mouse.up()
  await expect(mealsIn(page, /1 January/)).toHaveText(["Pie"])
  expect(saved[0]).toContainEqual({ date: friday, endDate: null, entryIds: [2] })
})
