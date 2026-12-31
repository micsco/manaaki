import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  getAllApiHouseholdsMealplansGet,
  getAllApiRecipesGet,
  getOneApiRecipesSlugGet,
  updateOneApiHouseholdsMealplansItemIdPut,
} from "../api/generated/sdk.gen"
import { toastManager } from "../lib/toastManager"
import { fireEvent, render, screen, waitFor, within } from "../test/render"
import { TodayMeals } from "./TodayMeals"

const hydration = vi.hoisted(() => ({ done: true }))

vi.mock("../api/generated/sdk.gen", () => ({
  getAllApiHouseholdsMealplansGet: vi.fn(),
  getAllApiRecipesGet: vi.fn(),
  getOneApiRecipesSlugGet: vi.fn(),
  updateOneApiHouseholdsMealplansItemIdPut: vi.fn(),
}))
vi.mock("../lib/toastManager", () => ({ toastManager: { add: vi.fn() } }))
vi.mock("./MealPlanDialog", () => ({
  MealPlanDialog: ({ date, entry, mealType, onClose }: any) => (
    <div role="dialog" aria-label="Plan meal">
      {[date, mealType, entry && `editing ${entry.recipe?.name ?? entry.title}`]
        .filter(Boolean)
        .join(" ")}
      <button onClick={onClose}>Close plan</button>
    </div>
  ),
}))
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, params, search, children, ...props }: any) => (
    <a
      href={params ? `/recipes/${params.id}/${params.slug}${search?.cook ? "?cook=true" : ""}` : to}
      {...props}
    >
      {children}
    </a>
  ),
  useHydrated: () => hydration.done,
}))

const today = "2026-12-25"
const lamb = {
  id: "11111111-1111-4111-8111-111111111111",
  slug: "roast-lamb",
  name: "Roast lamb",
  recipeServings: 8,
  prepTimeSeconds: 1800,
  performTimeSeconds: 14400,
  totalTimeSeconds: 18000,
  extras: { waitingTime: "rest 30 min" },
  recipeInstructions: [{ text: "Heat the oven to 230°C. Put the lamb in and lower it to 150°C." }],
}
const potatoes = {
  id: "22222222-2222-4222-8222-222222222222",
  slug: "roast-potatoes",
  name: "Roast potatoes",
  recipeServings: 4,
  prepTimeSeconds: 1200,
  performTimeSeconds: 3600,
  totalTimeSeconds: 4800,
  recipeInstructions: [{ text: "Heat the oven to 200C/180C fan/gas 6." }],
}
const sprouts = {
  id: "33333333-3333-4333-8333-333333333333",
  slug: "sprouts",
  name: "Sprouts",
  tools: [{ name: "Air Fryer", slug: "air-fryer" }],
  prepTimeSeconds: 900,
  performTimeSeconds: 900,
  totalTimeSeconds: 1800,
  recipeInstructions: [{ text: "Preheat oven to 220°C or air fryer to 175°C." }],
}
const airFryerPotatoes = {
  id: "55555555-5555-4555-8555-555555555555",
  slug: "roast-potatoes-air-fryer",
  name: "Roast potatoes (Air Fryer)",
  tools: [{ name: "Air Fryer", slug: "air-fryer" }],
  prepTimeSeconds: 1200,
  performTimeSeconds: 1800,
  totalTimeSeconds: 3000,
  extras: { ovenVersion: potatoes.id },
  recipeInstructions: [{ text: "Zone 1: Roast at 190°C for 30 minutes." }],
}
const linkedPotatoes = { ...potatoes, extras: { airFryerVersion: airFryerPotatoes.id } }

function served(...recipes: { id: string }[]) {
  return recipes.map((recipe, index) => ({
    id: index + 1,
    groupId: "group",
    userId: "user",
    date: today,
    entryType: "dinner",
    title: "",
    text: "Use the big tray",
    recipeScale: 1.5,
    recipeId: recipe.id,
    recipe,
  }))
}
const dinner = served(lamb, potatoes, sprouts)

function loadable(...recipes: { id: string }[]) {
  vi.mocked(getOneApiRecipesSlugGet).mockImplementation((async ({ path }: any) => ({
    data: recipes.find(recipe => recipe.id === path.slug),
  })) as never)
  vi.mocked(getAllApiRecipesGet).mockResolvedValue({
    data: { items: recipes, total_pages: 1 },
  } as never)
}

function planned(items: unknown[]) {
  vi.mocked(getAllApiHouseholdsMealplansGet).mockResolvedValue({ data: { items } } as never)
}

function startTimes() {
  return screen.getAllByRole("listitem").flatMap(item => {
    const heading = within(item).queryByRole("heading", { level: 3 })
    return heading ? [`${item.querySelector("time")?.textContent} ${heading.textContent}`] : []
  })
}

beforeEach(() => {
  hydration.done = true
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(`${today}T08:40:00`) })
  planned(dinner)
  loadable(lamb, potatoes, sprouts)
})
afterEach(() => {
  vi.useRealTimers()
  vi.clearAllMocks()
})

describe("TodayMeals", () => {
  it("shows one dinner with each dish in the order it needs to start", async () => {
    render(<TodayMeals />)
    expect(await screen.findByRole("heading", { name: "Dinner" })).toBeInTheDocument()
    expect(screen.getByText("Friday 25 December")).toBeInTheDocument()
    expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(1)
    expect(startTimes()).toEqual(["14:00 Roast lamb", "17:40 Roast potatoes", "18:30 Sprouts"])
    expect(screen.getByText("Next: Roast lamb at 14:00, in 5h 20m.")).toBeInTheDocument()
    expect(await screen.findByText("30m prep · 4h cook · rest 30 min · serves 8")).toBeVisible()
    expect(screen.getByRole("link", { name: "Cook Roast lamb" })).toHaveAttribute(
      "href",
      expect.stringContaining("?cook=true")
    )
    expect(getAllApiHouseholdsMealplansGet).toHaveBeenCalledWith({
      query: {
        start_date: today,
        end_date: "2026-12-31",
        include_week_entries: true,
        perPage: 500,
      },
    })
  })

  it("works every start back from the chosen time and keeps it after a reload", async () => {
    const view = render(<TodayMeals />)
    fireEvent.change(await screen.findByLabelText("Eat at, for dinner"), {
      target: { value: "15:00" },
    })
    expect(startTimes()).toEqual(["10:00 Roast lamb", "13:40 Roast potatoes", "14:30 Sprouts"])
    view.unmount()
    render(<TodayMeals />)
    expect(await screen.findByLabelText("Eat at, for dinner")).toHaveValue("15:00")
    expect(startTimes()[0]).toBe("10:00 Roast lamb")
  })

  it("keeps the last valid time while the field is being cleared", async () => {
    render(<TodayMeals />)
    const field = await screen.findByLabelText("Eat at, for dinner")
    fireEvent.change(field, { target: { value: "" } })
    expect(startTimes()[0]).toBe("14:00 Roast lamb")
    fireEvent.blur(field)
    expect(field).toHaveValue("19:00")
  })

  it("warns about one oven at two temperatures, moves the first dish earlier and undoes it", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    render(<TodayMeals />)
    expect(await screen.findByText("One oven, two temperatures")).toBeInTheDocument()
    const notice = within(screen.getByRole("status"))
    expect(notice.getByText(/from about 18:00 to 18:30/)).toBeInTheDocument()
    expect(notice.getAllByRole("listitem").map(item => item.textContent)).toEqual([
      "Roast lamb, 230°C then 150°C",
      "Roast potatoes, 200°C",
    ])
    await user.click(screen.getByRole("button", { name: "Start Roast lamb 30 minutes earlier" }))
    expect(screen.queryByText("One oven, two temperatures")).not.toBeInTheDocument()
    expect(startTimes()[0]).toBe("13:30 Roast lamb")
    expect(screen.getByText("Ready at 18:30, 30 minutes before you eat.")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Undo the earlier start for Roast lamb" }))
    expect(screen.getByText("One oven, two temperatures")).toBeInTheDocument()
    expect(startTimes()[0]).toBe("14:00 Roast lamb")
  })

  it("switches a dish to its air fryer version and warns that the fryer is shared", async () => {
    loadable(lamb, linkedPotatoes, airFryerPotatoes, sprouts)
    planned(served(lamb, linkedPotatoes, sprouts))
    vi.mocked(updateOneApiHouseholdsMealplansItemIdPut).mockImplementation((async () => {
      planned(served(lamb, airFryerPotatoes, sprouts))
      return { data: {} }
    }) as never)
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    render(<TodayMeals />)
    const methods = within(
      await screen.findByRole("group", { name: "Cooking method for Roast potatoes" })
    )
    expect(methods.getByRole("button", { name: "Oven" })).toHaveAttribute("aria-pressed", "true")
    expect(screen.queryByRole("group", { name: "Cooking method for Roast lamb" })).toBeNull()
    await user.click(methods.getByRole("button", { name: "Air fryer" }))
    expect(updateOneApiHouseholdsMealplansItemIdPut).toHaveBeenCalledWith({
      path: { item_id: 2 },
      body: {
        id: 2,
        groupId: "group",
        userId: "user",
        date: today,
        entryType: "dinner",
        title: "",
        text: "Use the big tray",
        recipeScale: 1.5,
        recipeId: airFryerPotatoes.id,
      },
    })
    expect(await screen.findByText("One air fryer, two dishes")).toBeInTheDocument()
    const notice = within(screen.getByRole("status"))
    expect(notice.getByText(/from about 18:45 to 19:00/)).toBeInTheDocument()
    expect(notice.getByText(/Give each dish its own drawer and use Sync/)).toBeInTheDocument()
    expect(
      notice.getByRole("button", { name: "Start Roast potatoes (Air Fryer) 15 minutes earlier" })
    ).toBeInTheDocument()
    expect(screen.queryByText("One oven, two temperatures")).not.toBeInTheDocument()
    expect(startTimes()).toContain("18:10 Roast potatoes (Air Fryer)")
  })

  it("keeps the plan and says so when a version can't be switched", async () => {
    loadable(linkedPotatoes, airFryerPotatoes)
    planned(served(linkedPotatoes))
    vi.mocked(updateOneApiHouseholdsMealplansItemIdPut).mockResolvedValue({ error: {} } as never)
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    render(<TodayMeals />)
    await user.click(await screen.findByRole("button", { name: "Air fryer" }))
    await waitFor(() =>
      expect(toastManager.add).toHaveBeenCalledWith({
        title: "Couldn't switch the recipe",
        description: "Your plan hasn't changed. Please try again.",
      })
    )
    expect(startTimes()).toEqual(["17:40 Roast potatoes"])
  })

  it("says when a dish that hasn't been started would be ready", async () => {
    vi.setSystemTime(new Date(`${today}T16:00:00`))
    render(<TodayMeals />)
    expect(await screen.findByText("Next: Roast potatoes at 17:40, in 1h 40m.")).toBeInTheDocument()
    expect(screen.getByText("Not started? It would be ready at 21:00.")).toBeInTheDocument()
  })

  it("still gives start times when a recipe can't be loaded for the oven check", async () => {
    vi.mocked(getOneApiRecipesSlugGet).mockResolvedValue({ error: {} } as never)
    render(<TodayMeals />)
    expect(
      await screen.findByText(
        "Couldn't load every recipe, so oven temperatures may not be checked."
      )
    ).toBeInTheDocument()
    expect(startTimes()).toHaveLength(3)
    expect(screen.queryByText("One oven, two temperatures")).not.toBeInTheDocument()
  })

  it("lists notes and recipes without times after the timed dishes", async () => {
    planned([
      { id: 5, date: today, entryType: "dinner", title: "Leftover pie" },
      {
        id: 6,
        date: today,
        entryType: "side",
        recipe: { id: "44444444-4444-4444-8444-444444444444", slug: "salad", name: "Salad" },
      },
      dinner[2],
    ])
    render(<TodayMeals />)
    await screen.findByRole("heading", { name: "Leftover pie" })
    expect(screen.getAllByRole("heading", { level: 3 }).map(title => title.textContent)).toEqual([
      "Sprouts",
      "Leftover pie",
      "Salad",
    ])
    expect(screen.getByText("Any time")).toBeInTheDocument()
    expect(screen.getByText("No cooking time on this recipe")).toBeInTheDocument()
  })

  it("adds a dish to a meal that already has one, and adjusts an existing dish", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    render(<TodayMeals />)
    await user.click(await screen.findByRole("button", { name: "Add a dish to dinner" }))
    expect(await screen.findByRole("dialog", { name: "Plan meal" })).toHaveTextContent(
      `${today} dinner`
    )
    await user.click(screen.getByRole("button", { name: "Close plan" }))
    await user.click(screen.getByRole("button", { name: "Adjust plan for Sprouts" }))
    expect(await screen.findByRole("dialog", { name: "Plan meal" })).toHaveTextContent(
      "editing Sprouts"
    )
  })

  it("doesn't treat a meal for any day this week as planned for today", async () => {
    planned([
      { id: 9, date: today, endDate: "2026-12-31", entryType: "dinner", title: "Curry" },
      { id: 8, date: "2026-12-27", entryType: "dinner", title: "Leftovers" },
    ])
    render(<TodayMeals />)
    expect(await screen.findByText("Nothing is planned for today.")).toBeInTheDocument()
    expect(screen.getByText(/Next up: Leftovers/)).toBeInTheDocument()
  })

  it("points to the next planned meal when nothing is planned today", async () => {
    planned([{ id: 8, date: "2026-12-27", entryType: "dinner", title: "Leftovers" }])
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    render(<TodayMeals />)
    expect(await screen.findByText("Nothing is planned for today.")).toBeInTheDocument()
    expect(screen.getByText("Next up: Leftovers on Sunday.")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "See the week" })).toHaveAttribute("href", "/plan")
    await user.click(screen.getByRole("button", { name: "Add a meal" }))
    expect(await screen.findByRole("dialog", { name: "Plan meal" })).toHaveTextContent(today)
  })

  it("offers a retry when the plan can't be loaded", async () => {
    vi.mocked(getAllApiHouseholdsMealplansGet).mockResolvedValueOnce({ error: {} } as never)
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    render(<TodayMeals />)
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load today's meals.")
    await user.click(screen.getByRole("button", { name: "Try again" }))
    expect(await screen.findByRole("heading", { name: "Dinner" })).toBeInTheDocument()
  })

  it("moves on to the new day at midnight", async () => {
    vi.setSystemTime(new Date(`${today}T23:59:45`))
    render(<TodayMeals />)
    await screen.findByRole("heading", { name: "Dinner" })
    vi.setSystemTime(new Date("2026-12-26T00:00:10"))
    fireEvent(document, new Event("visibilitychange"))
    await waitFor(() => expect(screen.getByText("Saturday 26 December")).toBeInTheDocument())
    expect(await screen.findByText("Nothing is planned for today.")).toBeInTheDocument()
  })

  it("waits for the browser before showing anything that depends on its clock", () => {
    hydration.done = false
    render(<TodayMeals />)
    expect(screen.getByRole("status")).toHaveTextContent("Loading today's meals…")
    expect(getAllApiHouseholdsMealplansGet).not.toHaveBeenCalled()
  })
})
