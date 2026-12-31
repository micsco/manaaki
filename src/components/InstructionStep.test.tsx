import userEvent from "@testing-library/user-event"
import { describe, expect, it } from "vitest"

import type { RecipeStep } from "../api/generated/types.gen"
import { render, screen, waitFor } from "../test/render"
import { InstructionStep } from "./InstructionStep"

const step: RecipeStep = { id: "step-1", text: "Boil the water.", title: null }
const stepWithSummary: RecipeStep = {
  id: "step-2",
  text: "Mix the sauce ingredients.",
  title: null,
  summary: "Drizzle sauce",
}
const stepWithEmptySummary: RecipeStep = {
  id: "step-3",
  text: "Toast the cashews.",
  title: null,
  summary: "   ",
}

describe("InstructionStep", () => {
  describe("rendering", () => {
    it("renders the step text", () => {
      render(<InstructionStep step={step} index={0} recipeId="recipe-1" />)
      expect(screen.getByText("Boil the water.")).toBeInTheDocument()
    })

    it("renders the step number", () => {
      render(<InstructionStep step={step} index={0} recipeId="recipe-1" />)
      expect(screen.getByText("1.")).toBeInTheDocument()
    })

    it("shows step number offset by index", () => {
      render(<InstructionStep step={step} index={2} recipeId="recipe-1" />)
      expect(screen.getByText("3.")).toBeInTheDocument()
    })

    it("renders a button with correct aria-label when unchecked", () => {
      render(<InstructionStep step={step} index={0} recipeId="recipe-1" />)
      const btn = screen.getByRole("button")
      expect(btn).toHaveAttribute("aria-label", "Step 1")
    })

    it("does not show a check icon when unchecked", () => {
      render(<InstructionStep step={step} index={0} recipeId="recipe-1" />)
      expect(screen.queryByRole("img", { hidden: true })).not.toBeInTheDocument()
    })
  })

  describe("summary field", () => {
    it("renders the summary in bold before the step text", () => {
      render(<InstructionStep step={stepWithSummary} index={0} recipeId="recipe-1" />)
      const strong = screen.getByText("Drizzle sauce")
      expect(strong.tagName).toBe("STRONG")
      expect(strong.closest("span")?.textContent).toContain("Mix the sauce ingredients.")
    })

    it("renders an em-dash separator between summary and text", () => {
      render(<InstructionStep step={stepWithSummary} index={0} recipeId="recipe-1" />)
      const textSpan = screen.getByText("Drizzle sauce").closest("span")
      expect(textSpan?.textContent).toContain(" — ")
    })

    it("does not render a summary prefix when summary is absent", () => {
      render(<InstructionStep step={step} index={0} recipeId="recipe-1" />)
      expect(screen.queryByText(/ — /)).not.toBeInTheDocument()
    })

    it("does not render a summary prefix when summary is whitespace only", () => {
      render(<InstructionStep step={stepWithEmptySummary} index={0} recipeId="recipe-1" />)
      expect(screen.queryByText(/ — /)).not.toBeInTheDocument()
    })

    it("includes summary in aria-label when present", () => {
      render(<InstructionStep step={stepWithSummary} index={1} recipeId="recipe-1" />)
      expect(screen.getByRole("button")).toHaveAttribute("aria-label", "Step 2: Drizzle sauce")
    })

    it("includes summary in aria-label when completed", async () => {
      const user = userEvent.setup()
      render(<InstructionStep step={stepWithSummary} index={1} recipeId="recipe-1" />)

      await user.click(screen.getByRole("button"))

      expect(screen.getByRole("button")).toHaveAttribute(
        "aria-label",
        "Step 2: Drizzle sauce, completed"
      )
    })

    it("does not include summary in aria-label when summary is whitespace only", () => {
      render(<InstructionStep step={stepWithEmptySummary} index={0} recipeId="recipe-1" />)
      expect(screen.getByRole("button")).toHaveAttribute("aria-label", "Step 1")
    })
  })

  describe("toggle behaviour", () => {
    it("marks as completed when clicked", async () => {
      const user = userEvent.setup()
      render(<InstructionStep step={step} index={0} recipeId="recipe-1" />)

      await user.click(screen.getByRole("button"))

      expect(screen.getByRole("button")).toHaveAttribute("aria-label", "Step 1, completed")
    })

    it("unmarks as completed when clicked a second time", async () => {
      const user = userEvent.setup()
      render(<InstructionStep step={step} index={0} recipeId="recipe-1" />)

      await user.click(screen.getByRole("button"))
      await user.click(screen.getByRole("button"))

      expect(screen.getByRole("button")).toHaveAttribute("aria-label", "Step 1")
    })
  })

  describe("session storage persistence", () => {
    it("persists checked state to localStorage", async () => {
      const user = userEvent.setup()
      render(<InstructionStep step={step} index={0} recipeId="recipe-1" />)

      await user.click(screen.getByRole("button"))

      expect(localStorage.getItem("manaaki:cooking:v1:recipe-recipe-1-step-0")).toBe("true")
    })

    it("restores checked state from localStorage after mount", async () => {
      localStorage.setItem("manaaki:cooking:v1:recipe-recipe-1-step-0", "true")

      render(<InstructionStep step={step} index={0} recipeId="recipe-1" />)

      await waitFor(() => {
        expect(screen.getByRole("button")).toHaveAttribute("aria-label", "Step 1, completed")
      })
    })
  })

  describe("posthog analytics", () => {
    it("does not throw when posthog is called", async () => {
      const user = userEvent.setup()
      render(<InstructionStep step={step} index={0} recipeId="recipe-1" />)
      await expect(user.click(screen.getByRole("button"))).resolves.not.toThrow()
    })
  })

  describe("timer integration", () => {
    const stepWithTimer: RecipeStep = {
      id: "step-timer-1",
      text: "Roast the vegetables for 25 minutes until tender.",
      title: null,
      summary: "Roast vegetables",
    }

    it("renders inline timer chip for duration expression", () => {
      render(<InstructionStep step={stepWithTimer} index={1} recipeId="recipe-1" />)

      expect(screen.getByRole("button", { name: "Start timer for 25 minutes" })).toBeInTheDocument()
    })

    it("clicking timer chip does not complete the step", async () => {
      const user = userEvent.setup()
      render(<InstructionStep step={stepWithTimer} index={1} recipeId="recipe-1" />)

      const timerButton = screen.getByRole("button", {
        name: "Start timer for 25 minutes",
      })
      const stepButton = screen.getByRole("button", {
        name: "Step 2: Roast vegetables",
      })

      await user.click(timerButton)

      expect(stepButton).toHaveAttribute("aria-label", "Step 2: Roast vegetables")
      expect(screen.getByRole("button", { name: /timer running/i })).toBeInTheDocument()
    })

    it("clicking step text marks step as completed", async () => {
      const user = userEvent.setup()
      render(<InstructionStep step={stepWithTimer} index={1} recipeId="recipe-1" />)

      const stepText = screen.getByText("Roast the vegetables for")
      await user.click(stepText)

      expect(
        screen.getByRole("button", { name: "Step 2: Roast vegetables, completed" })
      ).toBeInTheDocument()
    })

    it("offers a timer from Mealie's step duration when the text gives no time", async () => {
      const user = userEvent.setup()
      const step: RecipeStep = { id: "step-timer-2", text: "Simmer gently.", durationSeconds: 5400 }
      render(<InstructionStep step={step} index={0} recipeId="recipe-1" />)

      await user.click(screen.getByRole("button", { name: "Start timer for 1 hr 30 min" }))

      expect(screen.getByRole("button", { name: /timer running: 1:30:00/i })).toBeInTheDocument()
    })

    it("keeps the time written in the step when Mealie also stores a duration", () => {
      render(
        <InstructionStep
          step={{ ...stepWithTimer, durationSeconds: 60 }}
          index={1}
          recipeId="recipe-1"
        />
      )
      expect(screen.getAllByRole("button", { name: /start timer/i })).toHaveLength(1)
      expect(screen.getByRole("button", { name: "Start timer for 25 minutes" })).toBeInTheDocument()
    })
  })
})
