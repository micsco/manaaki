import { describe, expect, it, vi } from "vitest"

import type { DraftRequestRecipe } from "../../src/server/recipeVersionAi"
import { goodAirFryerDraft, ovenSource } from "../../src/test/fixtures/recipeVersionDrafts"
import { decisionJudge, geminiJudge, judgeContent, judgePrompt } from "./judge"

const recipe: DraftRequestRecipe = {
  name: ovenSource.name,
  description: "",
  servings: 4,
  method: "oven",
  ingredients: ovenSource.ingredients.map(line => line.text),
  steps: ovenSource.steps,
  notes: [],
  prepMinutes: 15,
  cookMinutes: 75,
  totalMinutes: 90,
  waitingNote: null,
}

describe("judgeContent", () => {
  it("caches everything before the draft for an hour, so each recipe's later drafts reuse it", () => {
    const [shared, draft] = judgeContent(recipe, "airFryer", goodAirFryerDraft, "1. Air fry.")
    expect(shared.cache_control).toEqual({ type: "ephemeral", ttl: "1h" })
    expect(shared.text).toContain("<original>")
    expect(shared.text).toContain("<reference>\n1. Air fry.\n</reference>")
    expect(shared.text).not.toContain(goodAirFryerDraft.name)
    expect(draft).not.toHaveProperty("cache_control")
    expect(draft.text).toContain(goodAirFryerDraft.name)
  })

  it("keeps the same text as the plain prompt the Gemini judge gets", () => {
    const [shared, draft] = judgeContent(recipe, "airFryer", goodAirFryerDraft)
    expect(`${shared.text}\n${draft.text}`).toBe(judgePrompt(recipe, "airFryer", goodAirFryerDraft))
  })
})

describe("geminiJudge", () => {
  it("calls the Interactions API with JSON Schema response_format and maps usage", async () => {
    const create = vi.fn().mockResolvedValue({
      output_text: JSON.stringify({
        scores: {
          appliance: 4,
          temperatures: 5,
          timings: 4,
          foodSafety: 5,
          completeness: 4,
          clarity: 5,
        },
        overall: 4,
        issues: [{ category: "timing", text: "Slightly optimistic preheat." }],
      }),
      usage: {
        total_input_tokens: 1200,
        total_cached_tokens: 0,
        total_output_tokens: 240,
        total_thought_tokens: 800,
      },
    })
    const judge = geminiJudge({ interactions: { create } } as never, "gemini-4-neon")
    const graded = await judge.grade(recipe, "airFryer", goodAirFryerDraft)
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        model: "gemini-4-neon",
        store: false,
        response_format: expect.objectContaining({
          type: "text",
          mime_type: "application/json",
        }),
        generation_config: { thinking_level: "high" },
      })
    )
    expect(graded.model).toBe("gemini-4-neon")
    expect(graded.verdict.overall).toBe(4)
    expect(graded.verdict.issues).toEqual([
      { category: "timing", text: "Slightly optimistic preheat." },
    ])
    expect(graded.usage).toMatchObject({
      inputTokens: 1200,
      cachedInputTokens: 0,
      outputTokens: 240,
      thinkingTokens: 800,
    })
    expect(graded.usage?.modelMs).toBeGreaterThanOrEqual(0)
  })
})

describe("decisionJudge", () => {
  it("maps 0-indexed scores to 1-5 and emits flagged issue categories sorted by probability", async () => {
    const create = vi.fn().mockResolvedValue({
      answers: {
        overall: { type: "score", score: 3.2, legend: {}, probabilities: {}, confidence: 0.8 },
        appliance: { type: "score", score: 3.5, legend: {}, probabilities: {}, confidence: 0.8 },
        temperatures: { type: "score", score: 4.0, legend: {}, probabilities: {}, confidence: 0.9 },
        timings: { type: "score", score: 2.8, legend: {}, probabilities: {}, confidence: 0.7 },
        foodSafety: { type: "score", score: 3.9, legend: {}, probabilities: {}, confidence: 0.9 },
        completeness: { type: "score", score: 3.0, legend: {}, probabilities: {}, confidence: 0.7 },
        clarity: { type: "score", score: 3.4, legend: {}, probabilities: {}, confidence: 0.8 },
        issue_liquid: { type: "noul", noul: 0.82, confidence: 0.82 },
        issue_droppedFlavourStep: { type: "noul", noul: 0.61, confidence: 0.61 },
        issue_droppedCueOrGarnish: { type: "noul", noul: 0.3, confidence: 0.7 },
        issue_droppedRestTime: { type: "noul", noul: 0.1, confidence: 0.9 },
        issue_capacity: { type: "noul", noul: 0.2, confidence: 0.8 },
      },
      usage: { total_input_tokens: 750 },
    })
    const judge = decisionJudge({ decisions: { create } } as never)
    const graded = await judge.grade(recipe, "airFryer", goodAirFryerDraft)
    expect(graded.model).toBe("gemini-decision-2")
    expect(graded.verdict.overall).toBe(4.2)
    expect(graded.verdict.scores.timings).toBe(3.8)
    expect(graded.verdict.issues.map(issue => issue.category)).toEqual(["liquid", "lostDetail"])
    expect(graded.usage).toMatchObject({ inputTokens: 750, outputTokens: 0, thinkingTokens: 0 })
  })
})
