import { expect, test } from "@playwright/test"

test.use({ serviceWorkers: "block", timezoneId: "Europe/London" })

const today = "2026-12-25"
const lamb = {
  id: "00000000-0000-4000-8000-000000000001",
  slug: "roast-lamb",
  name: "Roast lamb",
  prepTimeSeconds: 1800,
  performTimeSeconds: 14400,
  totalTimeSeconds: 18000,
  extras: { waitingTime: "rest 30 min" },
  recipeIngredient: [],
  recipeInstructions: [{ text: "Heat the oven to 230°C. Put the lamb in and lower it to 150°C." }],
}
const potatoes = {
  id: "00000000-0000-4000-8000-000000000002",
  slug: "roast-potatoes",
  name: "Roast potatoes",
  prepTimeSeconds: 1200,
  performTimeSeconds: 3600,
  totalTimeSeconds: 4800,
  extras: {},
  recipeIngredient: [],
  recipeInstructions: [{ text: "Heat the oven to 200C/180C fan/gas 6." }],
}

test("opens on today's meal, times every dish and settles an oven clash", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.clock.install({ time: new Date(`${today}T08:40:00Z`) })
  await page.route("**/api/households/mealplans?*", route =>
    route.fulfill({
      json: {
        items: [lamb, potatoes].map((recipe, index) => ({
          id: index + 1,
          date: today,
          entryType: "dinner",
          recipeId: recipe.id,
          recipe,
        })),
        total_pages: 1,
      },
    })
  )
  for (const recipe of [lamb, potatoes])
    await page.route(`**/api/recipes/${recipe.id}`, route => route.fulfill({ json: recipe }))

  await page.goto("/")
  await expect(page).toHaveURL(/\/today$/)
  await expect(page.getByRole("heading", { name: "On the table today" })).toBeVisible()
  await expect(
    page.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: "Today" })
  ).toHaveAttribute("aria-current", "page")

  await page.getByLabel("Eat at, for dinner").fill("15:00")
  await expect(page.getByText("Next: Roast lamb at 10:00, in 1h 20m.")).toBeVisible()
  await expect(page.getByText("One oven, two temperatures")).toBeVisible()
  await page.getByRole("button", { name: "Start Roast lamb 30 minutes earlier" }).click()
  await expect(page.getByText("One oven, two temperatures")).toBeHidden()
  await expect(page.getByText("Ready at 14:30, 30 minutes before you eat.")).toBeVisible()

  await page.reload()
  await expect(page.getByLabel("Eat at, for dinner")).toHaveValue("15:00")
  await expect(page.getByText("Next: Roast lamb at 09:30, in 50m.")).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath("today.png"), fullPage: true })
})
