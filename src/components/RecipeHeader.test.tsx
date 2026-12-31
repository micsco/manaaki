import { describe, expect, it, vi } from "vitest"

// AddToShoppingListButton uses React Query hooks; this test tree has no
// QueryClientProvider, so stub them (mirrors RecipeBody's test setup).
vi.mock("../hooks/useCurrentUser", () => ({
  useCurrentUser: vi.fn(() => ({ user: null, isAnonymous: true, groupSlug: null })),
}))
vi.mock("../hooks/useRecipeList", () => ({ useRecipeList: vi.fn(() => []) }))
vi.mock("../hooks/useShoppingList", () => ({
  useCurrentShoppingList: () => null,
  currentListQueryOptions: { queryKey: ["shopping", "current"] },
}))

import type { RecipeOut, RecipeSummary } from "../api/generated/types.gen"
import { useCurrentUser } from "../hooks/useCurrentUser"
import { useRecipeList } from "../hooks/useRecipeList"
import type { RecipeNavItem } from "../hooks/useRecipeNav"
import { takeRecipeNavigation } from "../lib/recipeTransition"
import { fixture } from "../test/fixture"
import { render, screen } from "../test/render"
import { encodeRecipeId } from "../utils/recipe"
import { RecipeHeader } from "./RecipeHeader"

vi.mock("@tanstack/react-router", async importOriginal => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>()
  return {
    ...actual,
    Link: ({ to, children, ...props }: any) => (
      <a href={to} {...props}>
        {children}
      </a>
    ),
  }
})

const minimalRecipe = fixture<RecipeOut>({
  id: "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
  slug: "banana-bread",
  name: "Banana Bread",
  recipeIngredient: [],
  recipeInstructions: [],
})

const prevRecipe: RecipeNavItem = {
  id: "11111111-1111-4111-8111-111111111111",
  slug: "apple-pie",
  name: "Apple Pie",
}
const nextRecipe: RecipeNavItem = {
  id: "22222222-2222-4222-8222-222222222222",
  slug: "carrot-cake",
  name: "Carrot Cake",
}

describe("RecipeHeader", () => {
  it("renders the recipe title", () => {
    render(<RecipeHeader recipe={minimalRecipe} img={null} />)
    expect(screen.getByRole("heading", { name: /banana bread/i })).toBeInTheDocument()
  })

  it("shows prep, cook and total times from structured durations", () => {
    render(
      <RecipeHeader
        recipe={{ ...minimalRecipe, prepTimeSeconds: 600, performTimeSeconds: 2400 }}
        img={null}
      />
    )
    expect(screen.getByText("10m").parentElement).toHaveTextContent(/prep/i)
    expect(screen.getByText("40m").parentElement).toHaveTextContent(/cook/i)
    expect(screen.getByText("50m").parentElement).toHaveTextContent(/total/i)
  })

  it("shows the waiting note under the total time", () => {
    render(
      <RecipeHeader
        recipe={{
          ...minimalRecipe,
          prepTimeSeconds: 900,
          performTimeSeconds: 1800,
          totalTimeSeconds: 12600,
          extras: { waitingTime: "marinate 3 h" },
        }}
        img={null}
      />
    )
    expect(screen.getByText("3h 30m").parentElement).toHaveTextContent("incl. marinate 3 h")
  })

  it("shows the waiting note on its own when there is no total", () => {
    render(
      <RecipeHeader
        recipe={{ ...minimalRecipe, extras: { waitingTime: "chill 1 h" } }}
        img={null}
      />
    )
    expect(screen.getByText("chill 1 h").parentElement).toHaveTextContent(/waiting/i)
  })

  it("shows the cooking method switch when an air fryer version is linked", () => {
    const airFryerId = "33333333-3333-4333-8333-333333333333"
    vi.mocked(useRecipeList).mockReturnValue(
      fixture<RecipeSummary[]>([
        { id: minimalRecipe.id, slug: "banana-bread", name: "Banana Bread" },
        { id: airFryerId, slug: "air-fryer-banana-bread", name: "Air Fryer Banana Bread" },
      ])
    )
    render(
      <RecipeHeader
        recipe={{ ...minimalRecipe, tools: [], extras: { airFryerVersion: airFryerId } }}
        img={null}
      />
    )
    expect(screen.getByRole("navigation", { name: "Cooking method" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Air fryer" })).toHaveAttribute(
      "href",
      `/recipes/${encodeRecipeId(airFryerId)}/air-fryer-banana-bread`
    )
  })

  it("renders an 'All recipes' back link", () => {
    render(<RecipeHeader recipe={minimalRecipe} img={null} />)
    expect(screen.getByRole("link", { name: /all recipes/i })).toBeInTheDocument()
  })

  it("does not render prev/next buttons when no recipes are provided", () => {
    render(<RecipeHeader recipe={minimalRecipe} img={null} />)
    expect(screen.queryByRole("link", { name: /previous recipe/i })).not.toBeInTheDocument()
    expect(screen.queryByRole("link", { name: /next recipe/i })).not.toBeInTheDocument()
  })

  it("renders both prev and next buttons when both recipes are provided", () => {
    render(
      <RecipeHeader
        recipe={minimalRecipe}
        img={null}
        prevRecipe={prevRecipe}
        nextRecipe={nextRecipe}
      />
    )
    expect(screen.getByRole("link", { name: /previous recipe/i })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /next recipe/i })).toBeInTheDocument()
  })

  it("links prev button to the correct encoded recipe URL", () => {
    render(
      <RecipeHeader
        recipe={minimalRecipe}
        img={null}
        prevRecipe={prevRecipe}
        nextRecipe={nextRecipe}
      />
    )
    expect(screen.getByRole("link", { name: /previous recipe/i })).toHaveAttribute(
      "href",
      `/recipes/${encodeRecipeId("11111111-1111-4111-8111-111111111111")}/apple-pie`
    )
  })

  it("links next button to the correct encoded recipe URL", () => {
    render(
      <RecipeHeader
        recipe={minimalRecipe}
        img={null}
        prevRecipe={prevRecipe}
        nextRecipe={nextRecipe}
      />
    )
    expect(screen.getByRole("link", { name: /next recipe/i })).toHaveAttribute(
      "href",
      `/recipes/${encodeRecipeId("22222222-2222-4222-8222-222222222222")}/carrot-cake`
    )
  })

  it("does not render nav buttons when both recipes are null", () => {
    render(<RecipeHeader recipe={minimalRecipe} img={null} prevRecipe={null} nextRecipe={null} />)
    expect(screen.queryByRole("link", { name: /previous recipe/i })).not.toBeInTheDocument()
    expect(screen.queryByRole("link", { name: /next recipe/i })).not.toBeInTheDocument()
  })

  it("does not render a 'View in Mealie' link (it now lives in the footer)", () => {
    render(<RecipeHeader recipe={minimalRecipe} img={null} />)
    expect(screen.queryByRole("link", { name: /view in mealie/i })).not.toBeInTheDocument()
  })

  it("renders the share button when the Web Share API is available", async () => {
    Object.defineProperty(navigator, "share", {
      value: vi.fn().mockResolvedValue(undefined),
      configurable: true,
      writable: true,
    })
    render(<RecipeHeader recipe={minimalRecipe} img={null} />)
    expect(await screen.findByRole("button", { name: /share recipe/i })).toBeInTheDocument()
    Object.defineProperty(navigator, "share", {
      value: undefined,
      configurable: true,
      writable: true,
    })
  })
})

it("keeps recipe photography and exposes planning to signed-in readers", () => {
  vi.mocked(useCurrentUser).mockReturnValue({ user: null, isAnonymous: false, groupSlug: null })
  render(<RecipeHeader recipe={minimalRecipe} img="/salad.webp" />)
  expect(screen.getByRole("img", { name: "Banana Bread" })).toHaveAttribute("src", "/salad.webp")
  expect(screen.getByRole("button", { name: "Add to meal plan" })).toBeInTheDocument()
})

it("records the slide direction when a neighbouring recipe is opened", () => {
  render(
    <RecipeHeader
      recipe={minimalRecipe}
      img={null}
      prevRecipe={prevRecipe}
      nextRecipe={nextRecipe}
    />
  )
  screen
    .getByRole("link", { name: "Next recipe" })
    .addEventListener("click", event => event.preventDefault())
  screen.getByRole("link", { name: "Next recipe" }).click()
  expect(takeRecipeNavigation(nextRecipe.id)).toBe("next")
  screen
    .getByRole("link", { name: "Previous recipe" })
    .addEventListener("click", event => event.preventDefault())
  screen.getByRole("link", { name: "Previous recipe" }).click()
  expect(takeRecipeNavigation(prevRecipe.id)).toBe("prev")
})

it("shows arrow key hints for keyboard users beside the recipe navigation", () => {
  render(
    <RecipeHeader
      recipe={minimalRecipe}
      img={null}
      prevRecipe={prevRecipe}
      nextRecipe={nextRecipe}
    />
  )
  const hint = screen.getByTestId("recipe-nav-hotkey-hint")
  expect(hint).toHaveTextContent("←→")
  expect(hint).toHaveAttribute("aria-hidden", "true")
  expect(hint).toHaveClass("hidden", "sm:any-pointer-fine:inline-flex")
  expect(screen.getByRole("link", { name: "Previous recipe" })).toHaveAttribute(
    "aria-keyshortcuts",
    "ArrowLeft"
  )
  expect(screen.getByRole("link", { name: "Next recipe" })).toHaveAttribute(
    "aria-keyshortcuts",
    "ArrowRight"
  )
})

it("omits the hints when there is nowhere to navigate", () => {
  render(<RecipeHeader recipe={minimalRecipe} img={null} />)
  expect(screen.queryByTestId("recipe-nav-hotkey-hint")).not.toBeInTheDocument()
})
