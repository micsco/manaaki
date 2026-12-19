import { beforeEach, describe, expect, it, vi } from "vitest"

import { classifyRecipeForConversion, resetClassificationCache } from "./recipeVersionDecisions"
import { recipeVersionPreflightHandler } from "./recipeVersionPreflightHandler"
import { buildSessionSetCookie } from "./session"

vi.mock("./recipeVersionDecisions", async importOriginal => ({
  ...(await importOriginal<typeof import("./recipeVersionDecisions")>()),
  createDecisionClient: vi.fn((_key: string, model: string) => ({ model, decide: vi.fn() })),
  withDecisionTelemetry: vi.fn((client: unknown) => client),
  classifyRecipeForConversion: vi.fn(),
}))

const RECIPE_ID = "1135368a-1a28-4b47-a422-dbf9d3a7bbc0"

function cookie(): string {
  const value = buildSessionSetCookie("user-token", false)
    .split(";")[0]
    .split("=")
    .slice(1)
    .join("=")
  return `manaaki_session=${value}`
}

function post(body: unknown, headers: Record<string, string> = { cookie: cookie() }) {
  return recipeVersionPreflightHandler(
    new Request("http://app/api/manaaki/recipe-versions/preflight", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    })
  )
}

beforeEach(() => {
  process.env.MEALIE_INTERNAL_URL = "http://mealie:9000"
  process.env.SESSION_SECRET = "unit-test-secret"
  process.env.GEMINI_API_KEY = "gemini-key"
  delete process.env.GEMINI_DECISION_MODEL
  resetClassificationCache()
  vi.clearAllMocks()
})

describe("recipeVersionPreflightHandler", () => {
  it("requires a signed-in session", async () => {
    const response = await post({ recipeId: RECIPE_ID }, {})
    expect(response.status).toBe(401)
  })

  it("returns available: false when Decisions is disabled", async () => {
    process.env.GEMINI_DECISION_MODEL = "none"
    const response = await post({ recipeId: RECIPE_ID })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ available: false })
  })

  it("classifies the recipe and returns fit ratings", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: RECIPE_ID,
          name: "Macaroni Cheese",
          recipeInstructions: [{ text: "Boil pasta and make a cheese sauce." }],
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    )
    vi.mocked(classifyRecipeForConversion).mockResolvedValueOnce({
      detectedMethod: "hob",
      methodConfidence: 0.88,
      fits: {
        oven: { rating: "good", score: 1.9 },
        airFryer: { rating: "moderate", score: 1.1 },
        slowCooker: { rating: "poor", score: 0.3 },
      },
      usage: { calls: 1, inputTokens: 300, ms: 120 },
    })
    const response = await post({ recipeId: RECIPE_ID })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      available: true,
      detectedMethod: "hob",
      methodConfidence: 0.88,
      fits: {
        oven: { rating: "good", score: 1.9 },
        airFryer: { rating: "moderate", score: 1.1 },
        slowCooker: { rating: "poor", score: 0.3 },
      },
    })
  })

  it("reuses the cached classification for the same recipe version", async () => {
    const body = {
      id: RECIPE_ID,
      dateUpdated: "2026-12-19T10:00:00Z",
      name: "Macaroni Cheese",
      recipeInstructions: [{ text: "Boil pasta." }],
    }
    vi.spyOn(globalThis, "fetch").mockImplementation(
      async () =>
        new Response(JSON.stringify(body), {
          status: 200,
          headers: { "content-type": "application/json" },
        })
    )
    vi.mocked(classifyRecipeForConversion).mockResolvedValueOnce({
      detectedMethod: "hob",
      methodConfidence: 0.88,
      fits: {
        oven: { rating: "good", score: 1.9 },
        airFryer: { rating: "moderate", score: 1.1 },
        slowCooker: { rating: "poor", score: 0.3 },
      },
      usage: { calls: 1, inputTokens: 300, ms: 120 },
    })
    expect((await post({ recipeId: RECIPE_ID })).status).toBe(200)
    expect((await post({ recipeId: RECIPE_ID })).status).toBe(200)
    expect(classifyRecipeForConversion).toHaveBeenCalledTimes(1)
  })
})
