import { describe, expect, it, vi } from "vitest"

import type { RecipeOut } from "../api/generated/types.gen"
import { fixture } from "../test/fixture"
import { render, screen } from "../test/render"
import { RecipeFooter } from "./RecipeFooter"

vi.mock("../hooks/useGroupSlug", () => ({
  useGroupSlug: () => "scottfamily",
}))

const recipe = fixture<RecipeOut>({
  id: "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
  slug: "banana-bread",
  name: "Banana Bread",
  recipeIngredient: [],
  recipeInstructions: [],
  notes: [],
})

describe("RecipeFooter", () => {
  it("renders the source as a cleaned domain linking to the full URL", () => {
    render(
      <RecipeFooter recipe={{ ...recipe, orgURL: "https://www.bbcgoodfood.com/recipes/123" }} />
    )
    const link = screen.getByRole("link", { name: "bbcgoodfood.com" })
    expect(link).toHaveAttribute("href", "https://www.bbcgoodfood.com/recipes/123")
    expect(link).toHaveAttribute("target", "_blank")
  })

  it("does not render a source when orgURL is absent", () => {
    render(<RecipeFooter recipe={recipe} />)
    expect(screen.queryByText(/source:/i)).not.toBeInTheDocument()
  })

  it("does not render a source link when orgURL uses a dangerous scheme", () => {
    render(<RecipeFooter recipe={{ ...recipe, orgURL: "javascript:alert(1)" }} />)
    expect(screen.queryByText(/source:/i)).not.toBeInTheDocument()
  })

  it("renders plain text instead of a link when orgURL is not an http(s) URL", () => {
    render(<RecipeFooter recipe={{ ...recipe, orgURL: "Grandma's cookbook" }} />)
    expect(screen.getByText("Grandma's cookbook")).toBeInTheDocument()
    expect(screen.queryByRole("link", { name: "Grandma's cookbook" })).not.toBeInTheDocument()
  })

  it("renders a 'View in Mealie' link with the correct URL", () => {
    render(<RecipeFooter recipe={recipe} />)
    const link = screen.getByRole("link", { name: /view in mealie/i })
    expect(link).toHaveAttribute(
      "href",
      "https://mealie.scottfamily.nz/g/scottfamily/r/banana-bread"
    )
    expect(link).toHaveAttribute("target", "_blank")
  })

  it("does not render the Mealie link when the recipe has no slug", () => {
    render(<RecipeFooter recipe={{ ...recipe, slug: "" }} />)
    expect(screen.queryByRole("link", { name: /view in mealie/i })).not.toBeInTheDocument()
  })
})
