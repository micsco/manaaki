import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import type { RecipeIngredientOutput, RecipeStep } from "../api/generated/types.gen"
import { CookModeWrapper, render, screen } from "../test/render"
import { IngredientsSection } from "./IngredientsSection"

vi.mock("../hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ user: { id: "user" }, isAnonymous: false, groupSlug: null }),
}))

const ingredients: RecipeIngredientOutput[] = [
  {
    display: "2 cups flour",
    originalText: "2 cups flour",
    quantity: 2,
    food: { name: "flour" },
    unit: null,
    note: null,
    title: null,
    referenceId: "1",
  },
  {
    display: "1 egg",
    originalText: "1 egg",
    quantity: 1,
    food: { name: "egg" },
    unit: null,
    note: null,
    title: null,
    referenceId: "2",
  },
]

const ingredientsWithSection: RecipeIngredientOutput[] = [
  {
    title: "Dry ingredients",
    originalText: null,
    quantity: null,
    food: null,
    unit: null,
    note: null,
    referenceId: "section",
  },
  ...ingredients,
]

describe("IngredientsSection", () => {
  describe("normal mode", () => {
    it("renders the Ingredients heading", () => {
      render(<IngredientsSection ingredients={ingredients} recipeId="test-recipe" />)
      expect(screen.getByRole("heading", { name: /ingredients/i })).toBeInTheDocument()
    })

    it("renders all ingredients", () => {
      render(<IngredientsSection ingredients={ingredients} recipeId="test-recipe" />)
      expect(screen.getAllByRole("button")).toHaveLength(2)
    })

    it("shows alternatives the recipe gives for an ingredient", () => {
      render(
        <IngredientsSection
          ingredients={[
            {
              ...ingredients[0],
              substitutions: [
                { substituteFood: { id: "spelt", name: "spelt flour", pluralName: null } },
              ],
            },
          ]}
          recipeId="test-recipe"
        />
      )
      expect(screen.getByText("or spelt flour")).toBeInTheDocument()
    })

    it("matches an alternative's plural to the ingredient line", () => {
      render(
        <IngredientsSection
          ingredients={[
            {
              ...ingredients[1],
              quantity: 2,
              food: { name: "onion" },
              substitutions: [
                { substituteFood: { id: "s", name: "shallot", pluralName: "shallots" } },
              ],
            },
          ]}
          recipeId="test-recipe"
        />
      )
      expect(screen.getByText("or shallots")).toBeInTheDocument()
    })

    it("shows the ingredient that carries a section title", () => {
      render(
        <IngredientsSection
          ingredients={[{ ...ingredients[0], title: "Dough" }, ingredients[1]]}
          recipeId="test-recipe"
        />
      )
      expect(screen.getByText("Dough")).toBeInTheDocument()
      expect(screen.getByRole("button", { name: "2 cups flour" })).toBeInTheDocument()
      expect(screen.getByRole("button", { name: "1 egg" })).toBeInTheDocument()
    })

    it("renders section title when ingredient has a title", () => {
      render(<IngredientsSection ingredients={ingredientsWithSection} recipeId="test-recipe" />)
      expect(screen.getByText("Dry ingredients")).toBeInTheDocument()
    })

    it("renders a check-all button for the section title and one per ingredient", () => {
      render(<IngredientsSection ingredients={ingredientsWithSection} recipeId="test-recipe" />)
      expect(screen.getAllByRole("button")).toHaveLength(3)
    })
  })

  describe("cook mode", () => {
    it("still renders the Ingredients heading", () => {
      render(<IngredientsSection ingredients={ingredients} recipeId="test-recipe" />, {
        wrapper: ({ children }) => <CookModeWrapper cookMode>{children}</CookModeWrapper>,
      })
      expect(screen.getByRole("heading", { name: /ingredients/i })).toBeInTheDocument()
    })

    it("renders all ingredient buttons", () => {
      render(<IngredientsSection ingredients={ingredients} recipeId="test-recipe" />, {
        wrapper: ({ children }) => <CookModeWrapper cookMode>{children}</CookModeWrapper>,
      })
      expect(screen.getAllByRole("button")).toHaveLength(2)
    })

    it("renders section titles in cook mode too", () => {
      render(<IngredientsSection ingredients={ingredientsWithSection} recipeId="test-recipe" />, {
        wrapper: ({ children }) => <CookModeWrapper cookMode>{children}</CookModeWrapper>,
      })
      expect(screen.getByText("Dry ingredients")).toBeInTheDocument()
    })
  })

  describe("servings selector", () => {
    it("does not render the servings selector when defaultServings is not provided", () => {
      render(<IngredientsSection ingredients={ingredients} recipeId="test-recipe" />)
      expect(screen.queryByRole("combobox")).not.toBeInTheDocument()
    })

    it("does not render the servings selector when defaultServings is null", () => {
      render(
        <IngredientsSection
          ingredients={ingredients}
          recipeId="test-recipe"
          defaultServings={null}
        />
      )
      expect(screen.queryByRole("combobox")).not.toBeInTheDocument()
    })

    it("does not render the servings selector when defaultServings is 0", () => {
      render(
        <IngredientsSection ingredients={ingredients} recipeId="test-recipe" defaultServings={0} />
      )
      expect(screen.queryByRole("combobox")).not.toBeInTheDocument()
    })

    it("renders the servings selector when defaultServings is a positive number", () => {
      render(
        <IngredientsSection ingredients={ingredients} recipeId="test-recipe" defaultServings={4} />
      )
      expect(screen.getByRole("combobox", { name: /servings/i })).toBeInTheDocument()
    })

    it("initialises the selector to the defaultServings value", () => {
      render(
        <IngredientsSection ingredients={ingredients} recipeId="test-recipe" defaultServings={4} />
      )
      expect(screen.getByText("4")).toBeInTheDocument()
    })

    it("trigger aria-label reflects the current servings count", () => {
      render(
        <IngredientsSection ingredients={ingredients} recipeId="test-recipe" defaultServings={4} />
      )
      expect(screen.getByRole("combobox", { name: /servings: 4/i })).toBeInTheDocument()
    })
  })

  describe("step-based ingredient grouping", () => {
    const linkedIngredients: RecipeIngredientOutput[] = [
      {
        display: "2 cups flour",
        originalText: "2 cups flour",
        quantity: 2,
        food: { name: "flour" },
        unit: null,
        note: null,
        title: null,
        referenceId: "ref-1",
      },
      {
        display: "1 egg",
        originalText: "1 egg",
        quantity: 1,
        food: { name: "egg" },
        unit: null,
        note: null,
        title: null,
        referenceId: "ref-2",
      },
      {
        display: "100g butter",
        originalText: "100g butter",
        quantity: 100,
        food: { name: "butter" },
        unit: null,
        note: null,
        title: null,
        referenceId: "ref-3",
      },
    ]

    const steps: RecipeStep[] = [
      {
        text: "Mix dry ingredients.",
        title: null,
        summary: "Dry mix",
        ingredientReferences: [{ referenceId: "ref-1" }],
      },
      {
        text: "Add wet ingredients.",
        title: null,
        summary: "Wet mix",
        ingredientReferences: [{ referenceId: "ref-2" }],
      },
      {
        text: "Bake.",
        title: null,
        summary: null,
        ingredientReferences: [],
      },
    ]

    it("renders step summary as section heading when steps are provided", () => {
      render(
        <IngredientsSection ingredients={linkedIngredients} recipeId="test-recipe" steps={steps} />
      )
      expect(screen.getByText("Dry mix")).toBeInTheDocument()
      expect(screen.getByText("Wet mix")).toBeInTheDocument()
    })

    it("renders section headers as check-all buttons", () => {
      render(
        <IngredientsSection ingredients={linkedIngredients} recipeId="test-recipe" steps={steps} />
      )
      expect(screen.getByRole("button", { name: /dry mix/i })).toBeInTheDocument()
      expect(screen.getByRole("button", { name: /wet mix/i })).toBeInTheDocument()
    })

    it("renders all ingredient buttons plus section check-all buttons", () => {
      render(
        <IngredientsSection ingredients={linkedIngredients} recipeId="test-recipe" steps={steps} />
      )
      const ingredientButtons = screen
        .getAllByRole("button")
        .filter(
          btn =>
            !["Dry mix", "Wet mix", "Recipe ingredients"].includes(btn.textContent?.trim() ?? "")
        )
      expect(ingredientButtons).toHaveLength(3)
    })

    it("places unreferenced ingredients under a 'Recipe ingredients' section", () => {
      render(
        <IngredientsSection ingredients={linkedIngredients} recipeId="test-recipe" steps={steps} />
      )
      expect(screen.getByRole("button", { name: /recipe ingredients/i })).toBeInTheDocument()
      expect(screen.getByRole("button", { name: /100g butter/i })).toBeInTheDocument()
      const headings = screen.getAllByRole("heading", { level: 3 }).map(h => h.textContent)
      expect(headings).not.toContain("Step 3")
    })

    it("duplicates ingredient into each referencing step group", () => {
      const multiRefIngredients: RecipeIngredientOutput[] = [
        {
          display: "salt",
          originalText: "salt",
          quantity: null,
          food: { name: "salt" },
          unit: null,
          note: null,
          title: null,
          referenceId: "shared",
        },
      ]
      const multiRefSteps: RecipeStep[] = [
        {
          text: "Season.",
          title: null,
          summary: "Step A",
          ingredientReferences: [{ referenceId: "shared" }],
        },
        {
          text: "Season again.",
          title: null,
          summary: "Step B",
          ingredientReferences: [{ referenceId: "shared" }],
        },
      ]
      render(
        <IngredientsSection
          ingredients={multiRefIngredients}
          recipeId="test-recipe"
          steps={multiRefSteps}
        />
      )
      expect(screen.getAllByText("salt")).toHaveLength(2)
    })

    it("behaves as before (no grouping) when steps prop is omitted", () => {
      render(<IngredientsSection ingredients={linkedIngredients} recipeId="test-recipe" />)
      expect(screen.queryByRole("heading", { level: 3 })).not.toBeInTheDocument()
      expect(screen.getAllByRole("button")).toHaveLength(3)
    })
  })
})

it("places the parsing prompt above unstructured ingredient text", () => {
  render(
    <IngredientsSection
      ingredients={[{ note: "275g lamb", display: "275g lamb" }]}
      recipeId="recipe"
    />
  )
  const action = screen.getByRole("button", { name: "Parse ingredients with AI" })
  const item = screen.getByRole("button", { name: /275g lamb/ })
  expect(action.compareDocumentPosition(item) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

it.each<RecipeIngredientOutput>([
  { food: { name: "salt" } },
  { unit: { name: "teaspoon" } },
  { quantity: 2 },
  { referencedRecipe: { id: "dressing" } },
])("hides the inline parsing prompt when an ingredient is structured: %j", ingredient => {
  render(<IngredientsSection ingredients={[{ note: "275g lamb" }, ingredient]} recipeId="recipe" />)
  expect(
    screen.queryByRole("button", { name: "Parse ingredients with AI" })
  ).not.toBeInTheDocument()
})

it("keeps the parsing prompt for unparsed ingredients alongside empty section rows", () => {
  render(
    <IngredientsSection
      ingredients={[{ title: "Salad" }, { quantity: 0, note: "275g lamb" }]}
      recipeId="recipe"
    />
  )
  expect(screen.getByRole("button", { name: "Parse ingredients with AI" })).toBeVisible()
})

describe("unit conversion", () => {
  const milk: RecipeIngredientOutput = {
    display: "1 cup milk",
    quantity: 1,
    unit: { id: "cup", name: "cup", pluralName: "cups", standardQuantity: 1, standardUnit: "cup" },
    food: { name: "milk" },
    referenceId: "milk",
  }
  const salt: RecipeIngredientOutput = {
    display: "1 teaspoon salt",
    quantity: 1,
    unit: {
      id: "tsp",
      name: "teaspoon",
      pluralName: "teaspoons",
      standardQuantity: 1 / 6,
      standardUnit: "fluid_ounce",
    },
    food: { name: "salt" },
    referenceId: "salt",
  }

  it("shows customary amounts in metric by default", () => {
    render(<IngredientsSection ingredients={[milk, salt]} recipeId="recipe" />)
    expect(screen.getByText("240")).toBeVisible()
    expect(screen.getByText("ml")).toBeVisible()
    expect(screen.queryByText("cup")).not.toBeInTheDocument()
  })

  it("keeps teaspoons as written in metric", () => {
    render(<IngredientsSection ingredients={[milk, salt]} recipeId="recipe" />)
    expect(screen.getByText("teaspoon")).toBeVisible()
  })

  it("converts after scaling servings", () => {
    localStorage.setItem("manaaki:cooking:v1:recipe-recipe-servings", "20")
    render(<IngredientsSection ingredients={[milk]} recipeId="recipe" defaultServings={4} />)
    expect(screen.getByText("1.2")).toBeVisible()
    expect(screen.getByText("litres")).toBeVisible()
  })

  it("shows the recipe as written when chosen", async () => {
    const user = userEvent.setup()
    render(<IngredientsSection ingredients={[milk]} recipeId="recipe" />)

    await user.click(screen.getByRole("combobox", { name: /units: metric/i }))
    await user.click(await screen.findByRole("option", { name: /as written/i }))

    expect(screen.getByText("cup")).toBeVisible()
    expect(screen.queryByText("ml")).not.toBeInTheDocument()
  })

  it("hides the units switch when nothing can convert", () => {
    render(<IngredientsSection ingredients={[salt]} recipeId="recipe" />)
    expect(screen.queryByRole("combobox", { name: /units/i })).not.toBeInTheDocument()
  })
})
