import userEvent from "@testing-library/user-event"
import { NuqsTestingAdapter } from "nuqs/adapters/testing"
import { describe, expect, it } from "vitest"

import type {
  CategoryOut,
  RecipeIngredientOutput,
  RecipeStep,
  TagOut,
} from "../api/generated/types.gen"
import { CookModeProvider } from "../contexts/CookModeContext"
import { fixture } from "../test/fixture"
import { render, screen } from "../test/render"
import { RecipeTabsMobile } from "./RecipeTabsMobile"

const ingredients: RecipeIngredientOutput[] = [
  {
    display: "200g pasta",
    originalText: "200g pasta",
    quantity: 200,
    food: { name: "pasta" },
    unit: null,
    note: null,
    title: null,
  },
]

const instructions: RecipeStep[] = [{ id: "step-1", text: "Boil water.", title: null }]

const categories = fixture<CategoryOut[]>([
  { id: "cat-1", slug: "midweek", name: "Midweek Meals", groupId: "g1" },
])

const tags = fixture<TagOut[]>([{ id: "tag-1", slug: "chicken", name: "Chicken", groupId: "g1" }])

function Wrapper({ children }: { children: React.ReactNode }) {
  return (
    <NuqsTestingAdapter>
      <CookModeProvider>{children}</CookModeProvider>
    </NuqsTestingAdapter>
  )
}

describe("RecipeTabsMobile", () => {
  it("renders Ingredients and Method tabs", () => {
    render(
      <Wrapper>
        <RecipeTabsMobile ingredients={ingredients} instructions={instructions} recipeId="r1" />
      </Wrapper>
    )
    expect(screen.getByRole("tab", { name: /ingredients/i })).toBeInTheDocument()
    expect(screen.getByRole("tab", { name: /method/i })).toBeInTheDocument()
  })

  it("does not render the Description tab when no description, categories or tags are provided", () => {
    render(
      <Wrapper>
        <RecipeTabsMobile ingredients={ingredients} instructions={instructions} recipeId="r1" />
      </Wrapper>
    )
    expect(screen.queryByRole("tab", { name: /description/i })).not.toBeInTheDocument()
  })

  it("renders the Description tab when a description is provided", () => {
    render(
      <Wrapper>
        <RecipeTabsMobile
          ingredients={ingredients}
          instructions={instructions}
          description="A tasty dish."
          recipeId="r1"
        />
      </Wrapper>
    )
    expect(screen.getByRole("tab", { name: /description/i })).toBeInTheDocument()
  })

  it("renders the Description tab when only categories are provided", () => {
    render(
      <Wrapper>
        <RecipeTabsMobile
          ingredients={ingredients}
          instructions={instructions}
          categories={categories}
          recipeId="r1"
        />
      </Wrapper>
    )
    expect(screen.getByRole("tab", { name: /description/i })).toBeInTheDocument()
  })

  it("renders the Description tab when only tags are provided", () => {
    render(
      <Wrapper>
        <RecipeTabsMobile
          ingredients={ingredients}
          instructions={instructions}
          tags={tags}
          recipeId="r1"
        />
      </Wrapper>
    )
    expect(screen.getByRole("tab", { name: /description/i })).toBeInTheDocument()
  })

  it("Ingredients tab is active by default", () => {
    render(
      <Wrapper>
        <RecipeTabsMobile ingredients={ingredients} instructions={instructions} recipeId="r1" />
      </Wrapper>
    )
    expect(screen.getByRole("tab", { name: /ingredients/i })).toHaveAttribute(
      "aria-selected",
      "true"
    )
  })

  it("switches to Method tab when clicked", async () => {
    const user = userEvent.setup()
    render(
      <Wrapper>
        <RecipeTabsMobile ingredients={ingredients} instructions={instructions} recipeId="r1" />
      </Wrapper>
    )
    await user.click(screen.getByRole("tab", { name: /method/i }))
    expect(screen.getByRole("tab", { name: /method/i })).toHaveAttribute("aria-selected", "true")
    expect(screen.getByRole("tab", { name: /ingredients/i })).toHaveAttribute(
      "aria-selected",
      "false"
    )
  })

  it("shows the description text in the Description tab when active", async () => {
    const user = userEvent.setup()
    render(
      <Wrapper>
        <RecipeTabsMobile
          ingredients={ingredients}
          instructions={instructions}
          description="A wonderful recipe for pasta lovers."
          recipeId="r1"
        />
      </Wrapper>
    )
    await user.click(screen.getByRole("tab", { name: /description/i }))
    expect(screen.getByText("A wonderful recipe for pasta lovers.")).toBeInTheDocument()
  })

  it("shows category and tag badges in the Description tab when active", async () => {
    const user = userEvent.setup()
    render(
      <Wrapper>
        <RecipeTabsMobile
          ingredients={ingredients}
          instructions={instructions}
          categories={categories}
          tags={tags}
          recipeId="r1"
        />
      </Wrapper>
    )
    await user.click(screen.getByRole("tab", { name: /description/i }))
    expect(screen.getByText("Midweek Meals")).toBeInTheDocument()
    expect(screen.getByText("Chicken")).toBeInTheDocument()
  })

  it("restores the Method tab after the component remounts", async () => {
    const user = userEvent.setup()
    const { unmount } = render(
      <Wrapper>
        <RecipeTabsMobile ingredients={ingredients} instructions={instructions} recipeId="r1" />
      </Wrapper>
    )
    await user.click(screen.getByRole("tab", { name: /method/i }))
    unmount()

    render(
      <Wrapper>
        <RecipeTabsMobile ingredients={ingredients} instructions={instructions} recipeId="r1" />
      </Wrapper>
    )
    expect(screen.getByRole("tab", { name: /method/i })).toHaveAttribute("aria-selected", "true")
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Boil water.")
  })

  it("remembers the selected tab separately for each recipe", async () => {
    const user = userEvent.setup()
    const { unmount } = render(
      <Wrapper>
        <RecipeTabsMobile ingredients={ingredients} instructions={instructions} recipeId="r1" />
      </Wrapper>
    )
    await user.click(screen.getByRole("tab", { name: /method/i }))
    unmount()

    render(
      <Wrapper>
        <RecipeTabsMobile ingredients={ingredients} instructions={instructions} recipeId="r2" />
      </Wrapper>
    )
    expect(screen.getByRole("tab", { name: /ingredients/i })).toHaveAttribute(
      "aria-selected",
      "true"
    )
  })

  it("falls back to Ingredients when the remembered tab is no longer available", async () => {
    const user = userEvent.setup()
    const { unmount } = render(
      <Wrapper>
        <RecipeTabsMobile
          ingredients={ingredients}
          instructions={instructions}
          description="A tasty dish."
          recipeId="r1"
        />
      </Wrapper>
    )
    await user.click(screen.getByRole("tab", { name: /description/i }))
    unmount()

    render(
      <Wrapper>
        <RecipeTabsMobile ingredients={ingredients} instructions={instructions} recipeId="r1" />
      </Wrapper>
    )
    expect(screen.getByRole("tab", { name: /ingredients/i })).toHaveAttribute(
      "aria-selected",
      "true"
    )
  })

  it("has a tablist with an accessible label", () => {
    render(
      <Wrapper>
        <RecipeTabsMobile ingredients={ingredients} instructions={instructions} recipeId="r1" />
      </Wrapper>
    )
    expect(screen.getByRole("tablist", { name: /recipe sections/i })).toBeInTheDocument()
  })
})

it("supports keyboard navigation between recipe sections", async () => {
  const user = userEvent.setup()
  render(
    <Wrapper>
      <RecipeTabsMobile ingredients={ingredients} instructions={instructions} recipeId="r1" />
    </Wrapper>
  )
  screen.getByRole("tab", { name: /ingredients/i }).focus()
  await user.keyboard("{ArrowRight}")
  expect(screen.getByRole("tab", { name: /method/i })).toHaveFocus()
  await user.keyboard("{Enter}")
  expect(screen.getByRole("tab", { name: /method/i })).toHaveAttribute("aria-selected", "true")
  expect(screen.getByRole("tabpanel")).toHaveTextContent("Boil water.")
})
