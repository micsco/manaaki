import { describe, expect, it, vi } from "vitest"

import { goodAirFryerDraft, ovenSource } from "../test/fixtures/recipeVersionDrafts"
import { installTestPostHog } from "../test/serverPostHog"
import {
  classifyRecipeForConversion,
  createDecisionClient,
  type DecisionClient,
  getCachedClassification,
  resetClassificationCache,
  setCachedClassification,
  type VerifyRecipeInput,
  verifyDraftSemantics,
  withDecisionTelemetry,
} from "./recipeVersionDecisions"

const mockCreate = vi.hoisted(() => vi.fn())
const mockCtor = vi.hoisted(() => vi.fn())

vi.mock("@google/genai", () => ({
  GoogleGenAI: class {
    decisions = { create: mockCreate }
    constructor(options: unknown) {
      mockCtor(options)
    }
  },
}))

const recipe: VerifyRecipeInput = {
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

describe("createDecisionClient", () => {
  it("uses v1beta and reports zero output tokens", async () => {
    mockCreate.mockResolvedValueOnce({
      answers: { check: { type: "noul", noul: 0.82, confidence: 0.82 } },
      usage: { total_input_tokens: 412 },
    })
    const client = createDecisionClient("api-key")
    const result = await client.decide({
      input: "test",
      questions: { check: { type: "noul", instructions: "Is this valid?" } },
    })
    expect(mockCtor).toHaveBeenCalledWith({ apiKey: "api-key", apiVersion: "v1beta" })
    expect(mockCreate).toHaveBeenCalledWith(
      {
        model: "gemini-decision-2",
        input: "test",
        questions: { check: { type: "noul", instructions: "Is this valid?" } },
        api_version: "v1beta",
      },
      expect.objectContaining({
        fetch_options: expect.objectContaining({ signal: expect.any(AbortSignal) }),
      })
    )
    expect(result.answers.check).toEqual({ type: "noul", noul: 0.82, confidence: 0.82 })
    expect(result.usage.inputTokens).toBe(412)
    expect(result.usage.calls).toBe(1)
  })
})

describe("verifyDraftSemantics", () => {
  it("separates repair problems from cook warnings using calibrated thresholds", async () => {
    const client: DecisionClient = {
      model: "gemini-decision-2",
      decide: vi.fn().mockResolvedValue({
        answers: {
          quality: { type: "score", score: 2.8, legend: {}, probabilities: {}, confidence: 0.7 },
          doneness: { type: "noul", noul: 0.62, confidence: 0.62 },
          droppedFlavourStep: { type: "noul", noul: 0.46, confidence: 0.54 },
          droppedCueOrGarnish: { type: "noul", noul: 0.34, confidence: 0.66 },
          droppedRestTime: { type: "noul", noul: 0.1, confidence: 0.9 },
          liquid: { type: "noul", noul: 0.25, confidence: 0.75 },
          capacity: { type: "noul", noul: 0.1, confidence: 0.9 },
          settings: { type: "noul", noul: 0.02, confidence: 0.98 },
          ingredients: { type: "noul", noul: 0.0, confidence: 1.0 },
        },
        usage: { calls: 1, inputTokens: 600, ms: 140 },
      }),
    }
    const result = await verifyDraftSemantics(client, recipe, "airFryer", goodAirFryerDraft)
    expect(result.scores.quality).toBeCloseTo(3.8)
    expect(result.problems.map(check => check.id)).toEqual(["ai-doneness", "ai-flavour-step"])
    expect(result.warnings.map(check => check.id)).toEqual([
      "ai-doneness",
      "ai-flavour-step",
      "ai-cue-or-garnish",
    ])
    expect(result.scores.defects.liquid).toBe(0.25)
    expect(result.usage).toEqual({ calls: 1, inputTokens: 600, ms: 140 })
  })
})

describe("classifyRecipeForConversion", () => {
  it("returns detected source method, confidence and appliance fit ratings", async () => {
    const client: DecisionClient = {
      model: "gemini-decision-2",
      decide: vi.fn().mockResolvedValue({
        answers: {
          sourceMethod: {
            type: "choice",
            choice: "hob",
            probabilities: { hob: 0.91, oven: 0.09 },
            confidence: 0.91,
          },
          fitOven: { type: "score", score: 1.2, legend: {}, probabilities: {}, confidence: 0.8 },
          fitAirFryer: {
            type: "score",
            score: 1.7,
            legend: {},
            probabilities: {},
            confidence: 0.85,
          },
          fitSlowCooker: {
            type: "score",
            score: 0.4,
            legend: {},
            probabilities: {},
            confidence: 0.9,
          },
        },
        usage: { calls: 1, inputTokens: 280, ms: 120 },
      }),
    }
    const result = await classifyRecipeForConversion(client, recipe)
    expect(result.detectedMethod).toBe("hob")
    expect(result.methodConfidence).toBe(0.91)
    expect(result.fits).toEqual({
      oven: { rating: "moderate", score: 1.2 },
      airFryer: { rating: "good", score: 1.7 },
      slowCooker: { rating: "poor", score: 0.4 },
    })
  })
})

describe("withDecisionTelemetry", () => {
  it("records a zero-output-token $ai_generation event", async () => {
    const posthog = installTestPostHog()
    try {
      const inner: DecisionClient = {
        model: "gemini-decision-2",
        decide: vi.fn().mockResolvedValue({
          answers: { ok: { type: "noul", noul: 0.99, confidence: 0.99 } },
          usage: { calls: 1, inputTokens: 320, ms: 150 },
        }),
      }
      const wrapped = withDecisionTelemetry(inner, "recipe_version_verify", "airFryer")
      await wrapped.decide({
        input: "hello",
        questions: { ok: { type: "noul", instructions: "Valid?" } },
      })
      await vi.waitFor(() => expect(posthog.capture).toHaveBeenCalled())
      const event = posthog.capture.mock.calls[0][0]
      expect(event.event).toBe("$ai_generation")
      expect(event.properties).toMatchObject({
        $ai_model: "gemini-decision-2",
        $ai_provider: "gemini",
        $ai_input_tokens: 320,
        $ai_output_tokens: 0,
        feature: "recipe_version_verify",
        target: "airFryer",
        question_count: 1,
      })
    } finally {
      await posthog.uninstall()
    }
  })
})

describe("classification cache", () => {
  it("reuses entries until the recipe version changes or the TTL expires", () => {
    resetClassificationCache()
    const sample = {
      detectedMethod: "hob" as const,
      methodConfidence: 0.9,
      fits: {
        oven: { rating: "good" as const, score: 1.8 },
        airFryer: { rating: "moderate" as const, score: 1.0 },
        slowCooker: { rating: "poor" as const, score: 0.3 },
      },
      usage: { calls: 1, inputTokens: 200, ms: 100 },
    }
    setCachedClassification("r1", "2026-12-01", sample, 1_000)
    expect(getCachedClassification("r1", "2026-12-01", 2_000)).toEqual(sample)
    expect(getCachedClassification("r1", "2026-12-02", 2_000)).toBeNull()
    expect(getCachedClassification("r1", "2026-12-01", 1_000 + 11 * 60_000)).toBeNull()
  })
})
