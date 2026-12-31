import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import userEvent from "@testing-library/user-event"
import React from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import * as sdk from "../api/generated/sdk.gen"
import type { CategoryOut, RecipeSummary, TagOut, ToolOut } from "../api/generated/types.gen"
import {
  RecipeCardInfoBadges,
  RecipeCardTimeBadge,
  RecipeCardToolBadges,
} from "../components/RecipeCardMeta"
import { useCurrentUser } from "../hooks/useCurrentUser"
import { readDraft } from "../hooks/usePersistentDraft"
import { fixture } from "../test/fixture"
import { render, screen, waitFor } from "../test/render"
import { Route } from "./recipes.index"

vi.mock("../hooks/useCurrentUser", () => ({
  useCurrentUser: vi.fn(() => ({ user: null, isAnonymous: false, groupSlug: null })),
}))
vi.mock("../components/ImportRecipeModal", () => ({
  ImportRecipeModal: ({
    open,
    onOpenChange,
  }: {
    open: boolean
    onOpenChange: (open: boolean) => void
  }) =>
    open ? (
      <div role="dialog">
        Import Recipe
        <button onClick={() => onOpenChange(false)}>Close import</button>
      </div>
    ) : null,
}))

vi.mock("../contexts/MotionPermissionContext", () => ({
  useMotionPermissionContext: vi.fn(() => ({ state: "granted", request: vi.fn() })),
  MotionPermissionProvider: ({ children }: { children: React.ReactNode }) => children,
}))

vi.mock("../api/generated/sdk.gen", () => ({
  getAllApiRecipesGet: vi.fn(),
  getAllApiRecipesTimelineEventsGet: vi.fn(),
  getAllApiHouseholdsMealplansGet: vi.fn(),
}))

vi.mock("../manaaki.svg?react", () => ({
  default: () => null,
}))

const baseRecipe = fixture<RecipeSummary>({
  id: "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
  slug: "banana-bread",
  name: "Banana Bread",
})

describe("RecipeCardTimeBadge", () => {
  it("shows formatted time when totalTime is present", () => {
    render(<RecipeCardTimeBadge recipe={{ ...baseRecipe, totalTime: "30 minutes" }} />)
    expect(screen.getByText("30m")).toBeInTheDocument()
  })

  it("shows hours and minutes formatted compactly", () => {
    render(<RecipeCardTimeBadge recipe={{ ...baseRecipe, totalTime: "1 hour 15 minutes" }} />)
    expect(screen.getByText("1h 15m")).toBeInTheDocument()
  })

  it("shows freeform time strings as-is", () => {
    render(
      <RecipeCardTimeBadge
        recipe={{ ...baseRecipe, totalTime: "10 mins, plus 2 hrs marinating" }}
      />
    )
    expect(screen.getByText("10 mins, plus 2 hrs marinating")).toBeInTheDocument()
  })

  it("does not show time when totalTime is null", () => {
    const { container } = render(
      <RecipeCardTimeBadge recipe={{ ...baseRecipe, totalTime: null }} />
    )
    expect(container.firstChild).toBeNull()
  })

  it("does not show time when totalTime is 'none'", () => {
    const { container } = render(
      <RecipeCardTimeBadge recipe={{ ...baseRecipe, totalTime: "none" }} />
    )
    expect(container.firstChild).toBeNull()
  })
})

describe("RecipeCardInfoBadges", () => {
  it("does not show servings", () => {
    render(<RecipeCardInfoBadges recipe={{ ...baseRecipe, recipeServings: 4 }} />)
    expect(screen.queryByText(/serving/)).not.toBeInTheDocument()
  })

  it("shows star rating when present", () => {
    render(<RecipeCardInfoBadges recipe={{ ...baseRecipe, rating: 5 }} />)
    expect(screen.getByLabelText("5 out of 5 stars")).toBeInTheDocument()
  })

  it("does not show rating when rating is null", () => {
    const { container } = render(<RecipeCardInfoBadges recipe={{ ...baseRecipe, rating: null }} />)
    expect(container.firstChild).toBeNull()
  })

  it("does not render the recipe description", () => {
    render(
      <RecipeCardInfoBadges
        recipe={{ ...baseRecipe, description: "A lovely moist banana bread recipe." }}
      />
    )
    expect(screen.queryByText(/lovely moist/)).not.toBeInTheDocument()
  })
})

describe("RecipeCardToolBadges", () => {
  describe("slow cooker", () => {
    it("shows slow cooker badge when tools array contains 'Slow Cooker'", () => {
      render(
        <RecipeCardToolBadges
          recipe={{
            ...baseRecipe,
            tools: fixture<ToolOut[]>([{ id: "1", name: "Slow Cooker", slug: "slow-cooker" }]),
          }}
        />
      )
      expect(screen.getByText("Slow cooker")).toBeInTheDocument()
    })

    it("shows slow cooker badge when a tag matches", () => {
      render(
        <RecipeCardToolBadges
          recipe={{
            ...baseRecipe,
            tags: fixture<TagOut[]>([{ name: "Slow Cooker", slug: "slow-cooker" }]),
          }}
        />
      )
      expect(screen.getByText("Slow cooker")).toBeInTheDocument()
    })

    it("shows slow cooker badge when a category matches", () => {
      render(
        <RecipeCardToolBadges
          recipe={{
            ...baseRecipe,
            recipeCategory: fixture<CategoryOut[]>([
              { name: "Slow Cooker Meals", slug: "slow-cooker-meals" },
            ]),
          }}
        />
      )
      expect(screen.getByText("Slow cooker")).toBeInTheDocument()
    })

    it("matches case-insensitively", () => {
      render(
        <RecipeCardToolBadges
          recipe={{
            ...baseRecipe,
            tools: fixture<ToolOut[]>([{ id: "1", name: "slow cooker", slug: "slow-cooker" }]),
          }}
        />
      )
      expect(screen.getByText("Slow cooker")).toBeInTheDocument()
    })
  })

  describe("air fryer", () => {
    it("shows air fryer badge when tools array contains 'Air Fryer'", () => {
      render(
        <RecipeCardToolBadges
          recipe={{
            ...baseRecipe,
            tools: fixture<ToolOut[]>([{ id: "2", name: "Air Fryer", slug: "air-fryer" }]),
          }}
        />
      )
      expect(screen.getByText("Air fryer")).toBeInTheDocument()
    })

    it("matches case-insensitively", () => {
      render(
        <RecipeCardToolBadges
          recipe={{
            ...baseRecipe,
            tools: fixture<ToolOut[]>([{ id: "2", name: "air fryer", slug: "air-fryer" }]),
          }}
        />
      )
      expect(screen.getByText("Air fryer")).toBeInTheDocument()
    })
  })

  it("shows multiple tool badges when multiple tools match", () => {
    render(
      <RecipeCardToolBadges
        recipe={{
          ...baseRecipe,
          tools: fixture<ToolOut[]>([
            { id: "1", name: "Slow Cooker", slug: "slow-cooker" },
            { id: "2", name: "Air Fryer", slug: "air-fryer" },
          ]),
        }}
      />
    )
    expect(screen.getByText("Slow cooker")).toBeInTheDocument()
    expect(screen.getByText("Air fryer")).toBeInTheDocument()
  })

  it("renders nothing when no matching tools, tags or categories", () => {
    const { container } = render(
      <RecipeCardToolBadges
        recipe={{
          ...baseRecipe,
          tools: fixture<ToolOut[]>([{ id: "3", name: "Stand Mixer", slug: "stand-mixer" }]),
          tags: fixture<TagOut[]>([{ name: "Dinner", slug: "dinner" }]),
        }}
      />
    )
    expect(container.firstChild).toBeNull()
  })

  it("renders nothing when tools, tags and categories are all empty", () => {
    const { container } = render(
      <RecipeCardToolBadges
        recipe={{
          ...baseRecipe,
          tools: fixture<ToolOut[]>([]),
          tags: fixture<TagOut[]>([]),
          recipeCategory: fixture<CategoryOut[]>([]),
        }}
      />
    )
    expect(container.firstChild).toBeNull()
  })
})

const mockGetAll = vi.mocked(sdk.getAllApiRecipesGet)
const useLoaderDataSpy = vi.spyOn(Route, "useLoaderData")

beforeEach(() => {
  useLoaderDataSpy.mockReturnValue(undefined)
})

function RecipeListWrapper() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const RecipeList = Route.options.component as React.ComponentType
  return React.createElement(
    QueryClientProvider,
    { client: queryClient },
    React.createElement(RecipeList)
  )
}

describe("RecipeList loading state", () => {
  it("shows a loading status region while data is pending", () => {
    mockGetAll.mockReturnValue(new Promise(() => undefined) as any)
    render(<RecipeListWrapper />)
    expect(screen.getByRole("status", { name: /loading recipes/i })).toBeInTheDocument()
  })

  it("shows the Recipes heading while loading", () => {
    mockGetAll.mockReturnValue(new Promise(() => undefined) as any)
    render(<RecipeListWrapper />)
    expect(screen.getByRole("heading", { name: /^recipes$/i })).toBeInTheDocument()
  })

  it("keeps branding and account navigation in the shared shell", () => {
    mockGetAll.mockReturnValue(new Promise(() => undefined) as any)
    render(<RecipeListWrapper />)
    expect(screen.queryByRole("button", { name: /about manaaki/i })).not.toBeInTheDocument()
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument()
  })

  it("shows an Import recipe button", () => {
    mockGetAll.mockReturnValue(new Promise(() => undefined) as any)
    render(<RecipeListWrapper />)
    expect(screen.getByRole("button", { name: /import recipe/i })).toBeInTheDocument()
  })

  it("opens the Import modal when the Import button is clicked", async () => {
    const user = userEvent.setup()
    mockGetAll.mockReturnValue(new Promise(() => undefined) as any)
    render(<RecipeListWrapper />)
    await user.click(screen.getByRole("button", { name: /import recipe/i }))
    expect(screen.getByRole("dialog")).toBeInTheDocument()
    expect(await screen.findByText("Import Recipe")).toBeInTheDocument()
  })

  it("reopens the Import modal after a reload", async () => {
    const user = userEvent.setup()
    mockGetAll.mockReturnValue(new Promise(() => undefined) as any)
    const first = render(<RecipeListWrapper />)
    await user.click(screen.getByRole("button", { name: /import recipe/i }))
    expect(await screen.findByText("Import Recipe")).toBeInTheDocument()
    first.unmount()

    render(<RecipeListWrapper />)
    expect(await screen.findByText("Import Recipe")).toBeInTheDocument()
  })

  it("forgets the Import modal once it is closed", async () => {
    const user = userEvent.setup()
    mockGetAll.mockReturnValue(new Promise(() => undefined) as any)
    render(<RecipeListWrapper />)
    await user.click(screen.getByRole("button", { name: /import recipe/i }))
    await user.click(await screen.findByRole("button", { name: "Close import" }))

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(readDraft("import-recipe:open")).toBeNull()
  })

  it("shows the search bar while loading", () => {
    mockGetAll.mockReturnValue(new Promise(() => undefined) as any)
    render(<RecipeListWrapper />)
    expect(screen.getByRole("searchbox", { name: /search recipes/i })).toBeInTheDocument()
  })

  it("does not show recipe count while loading", () => {
    mockGetAll.mockReturnValue(new Promise(() => undefined) as any)
    render(<RecipeListWrapper />)
    expect(screen.queryByText(/\d+ recipes/i)).not.toBeInTheDocument()
  })
})

describe("RecipeList error state", () => {
  it("shows an actionable error when recipes fail to load", async () => {
    mockGetAll.mockResolvedValue({
      data: undefined,
      response: new Response(null, { status: 401 }),
    } as never)

    render(<RecipeListWrapper />)

    expect(await screen.findByRole("alert")).toHaveTextContent(/unable to load recipes/i)
    expect(screen.getByRole("button", { name: /try again/i })).toBeInTheDocument()
  })

  it("loads recipes after retrying a failed request", async () => {
    const user = userEvent.setup()
    mockGetAll
      .mockResolvedValueOnce({
        data: undefined,
        response: new Response(null, { status: 401 }),
      } as never)
      .mockResolvedValueOnce({
        data: { items: [{ ...baseRecipe, id: undefined }], total_pages: 1 },
      } as never)

    render(<RecipeListWrapper />)
    await user.click(await screen.findByRole("button", { name: /try again/i }))

    expect(await screen.findByRole("heading", { name: /banana bread/i })).toBeInTheDocument()
  })
})

it("hides import for visitors", () => {
  vi.mocked(useCurrentUser).mockReturnValue({ user: null, isAnonymous: true, groupSlug: null })
  mockGetAll.mockReturnValue(new Promise(() => undefined) as any)
  render(<RecipeListWrapper />)
  expect(screen.queryByRole("button", { name: /import recipe/i })).not.toBeInTheDocument()
})

vi.mock("@tanstack/react-router", async importOriginal => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
}))

describe("household cooking suggestions", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetAll.mockResolvedValue({ data: { items: [baseRecipe], total_pages: 1 } } as never)
    vi.mocked(sdk.getAllApiHouseholdsMealplansGet).mockResolvedValue({
      data: { items: [] },
    } as never)
    vi.mocked(sdk.getAllApiRecipesTimelineEventsGet).mockResolvedValue({
      data: {
        items: [1, 2].map(daysAgo => {
          const date = new Date()
          date.setDate(date.getDate() - daysAgo)
          return {
            id: String(daysAgo),
            recipeId: baseRecipe.id,
            householdId: "home",
            subject: "Mike made this for dinner",
            eventType: "info",
            timestamp: date.toISOString(),
          }
        }),
      },
    } as never)
  })

  it("does not request private history for anonymous visitors", async () => {
    vi.mocked(useCurrentUser).mockReturnValue({ user: null, isAnonymous: true, groupSlug: null })
    render(<RecipeListWrapper />)
    expect(await screen.findByRole("heading", { name: "Banana Bread" })).toBeInTheDocument()
    expect(sdk.getAllApiRecipesTimelineEventsGet).not.toHaveBeenCalled()
    expect(sdk.getAllApiHouseholdsMealplansGet).not.toHaveBeenCalled()
    expect(screen.queryByRole("list", { name: "Recently popular" })).not.toBeInTheDocument()
  })

  it("shows discovery for signed-in users and hides it while searching", async () => {
    vi.mocked(useCurrentUser).mockReturnValue({
      user: { id: "user", householdId: "home" },
      isAnonymous: false,
    } as never)
    render(<RecipeListWrapper />)
    expect(await screen.findByRole("list", { name: "Recently popular" })).toBeInTheDocument()
    const user = userEvent.setup()
    await user.type(screen.getByRole("searchbox", { name: /search recipes/i }), "banana")
    expect(screen.queryByRole("list", { name: "Recently popular" })).not.toBeInTheDocument()
    await user.clear(screen.getByRole("searchbox", { name: /search recipes/i }))
    expect(await screen.findByRole("list", { name: "Recently popular" })).toBeInTheDocument()
    expect(sdk.getAllApiRecipesTimelineEventsGet).toHaveBeenCalledTimes(1)
  })

  it("discards the previous household snapshot on account changes and logout", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const RecipeList = Route.options.component as React.ComponentType
    const view = () => (
      <QueryClientProvider client={client}>
        <RecipeList />
      </QueryClientProvider>
    )
    vi.mocked(useCurrentUser).mockReturnValue({
      user: { id: "user", householdId: "home" },
      isAnonymous: false,
    } as never)
    const { rerender } = render(view())
    expect(await screen.findByRole("list", { name: "Recently popular" })).toBeInTheDocument()
    vi.mocked(sdk.getAllApiRecipesTimelineEventsGet).mockReturnValue(
      new Promise(() => undefined) as never
    )
    vi.mocked(useCurrentUser).mockReturnValue({
      user: { id: "other", householdId: "other-home" },
      isAnonymous: false,
    } as never)
    rerender(view())
    expect(screen.queryByRole("list", { name: "Recently popular" })).not.toBeInTheDocument()
    await waitFor(() => expect(sdk.getAllApiRecipesTimelineEventsGet).toHaveBeenCalledTimes(2))
    expect(
      client.getQueryCache().findAll({ queryKey: ["recipeDiscovery", "other", "other-home"] })
    ).toHaveLength(1)
    vi.mocked(useCurrentUser).mockReturnValue({ user: null, isAnonymous: true, groupSlug: null })
    rerender(view())
    expect(
      screen.queryByRole("status", { name: "Loading cooking suggestions" })
    ).not.toBeInTheDocument()
    expect(screen.queryByRole("list", { name: "Recently popular" })).not.toBeInTheDocument()
    expect(sdk.getAllApiRecipesTimelineEventsGet).toHaveBeenCalledTimes(2)
    client.clear()
  })
})

describe("RecipeList SSR preloaded recipes", () => {
  it("renders preloaded recipes immediately without showing the loading skeleton", () => {
    useLoaderDataSpy.mockReturnValueOnce([baseRecipe])
    mockGetAll.mockReturnValue(new Promise(() => undefined) as never)

    render(<RecipeListWrapper />)

    expect(screen.queryByRole("status", { name: /loading recipes/i })).not.toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Banana Bread" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /banana bread/i })).toHaveAttribute(
      "href",
      expect.stringContaining("/banana-bread")
    )
  })
})
