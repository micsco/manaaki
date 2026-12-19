import { z } from "zod"

import { getOneApiRecipesSlugGet } from "../api/generated"
import type { CookingMethod } from "../utils/recipeVersions"
import { geminiApiKey, geminiDecisionModel } from "./env"
import { createMealieClient } from "./mealieClient"
import { upstreamFailureResponse } from "./mealieUpstream"
import {
  type ApplianceFit,
  classifyRecipeForConversion,
  createDecisionClient,
  type DetectedCookingMethod,
  getCachedClassification,
  setCachedClassification,
  withDecisionTelemetry,
} from "./recipeVersionDecisions"
import { toDraftRecipe } from "./recipeVersionSource"
import { readSessionToken } from "./session"

const MAX_BODY_BYTES = 1024

const requestSchema = z.object({
  recipeId: z.uuid(),
})

export type PreflightResponse =
  | {
      available: true
      detectedMethod: DetectedCookingMethod | null
      methodConfidence: number
      fits: Record<CookingMethod, ApplianceFit>
    }
  | { available: false }

function json(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  })
}

export async function recipeVersionPreflightHandler(request: Request): Promise<Response> {
  const token = readSessionToken(request)
  if (!token) return json({ error: "Sign in to create recipe versions." }, 401)

  const keyForDecisions = geminiApiKey()
  const decisionModel = geminiDecisionModel()
  if (!keyForDecisions || !decisionModel)
    return json({ available: false } satisfies PreflightResponse)

  const raw = await request.text()
  if (raw.length > MAX_BODY_BYTES) return json({ error: "That request is too large." }, 413)

  let body: unknown
  try {
    body = JSON.parse(raw)
  } catch {
    return json({ error: "The request wasn't valid JSON." }, 400)
  }
  const parsed = requestSchema.safeParse(body)
  if (!parsed.success) return json({ error: "Choose a valid recipe." }, 400)

  let recipe
  try {
    const result = await getOneApiRecipesSlugGet({
      client: createMealieClient(token),
      path: { slug: parsed.data.recipeId },
      throwOnError: false,
    })
    const status = result.response?.status
    if (status === 401) return json({ error: "Your session has expired. Sign in again." }, 401)
    if (status === 404 || (!result.data && status && status < 500))
      return json({ error: "That recipe couldn't be found." }, 404)
    if (!result.data) return json({ available: false } satisfies PreflightResponse)
    recipe = result.data
  } catch (failure) {
    return (
      upstreamFailureResponse(failure) ?? json({ available: false } satisfies PreflightResponse)
    )
  }

  try {
    const cached = getCachedClassification(parsed.data.recipeId, recipe.dateUpdated)
    const classified =
      cached ??
      (await classifyRecipeForConversion(
        withDecisionTelemetry(
          createDecisionClient(keyForDecisions, decisionModel),
          "recipe_version_preflight"
        ),
        toDraftRecipe(recipe),
        request.signal
      ))
    if (!cached) {
      setCachedClassification(parsed.data.recipeId, recipe.dateUpdated, classified)
    }
    return json({
      available: true,
      detectedMethod: classified.detectedMethod,
      methodConfidence: classified.methodConfidence,
      fits: classified.fits,
    } satisfies PreflightResponse)
  } catch (error) {
    if (!request.signal.aborted) {
      console.warn(
        JSON.stringify({
          event: "recipe_version_preflight_failed",
          recipeId: parsed.data.recipeId,
          error: error instanceof Error ? error.message : String(error),
        })
      )
    }
    return json({ available: false } satisfies PreflightResponse)
  }
}
