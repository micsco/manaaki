import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"

import { updateOneApiHouseholdsMealplansItemIdPut } from "../api/generated/sdk.gen"
import type { PlanEntryOut, RecipeOut } from "../api/generated/types.gen"
import { usePostHog } from "../contexts/AnalyticsContext"
import { recipeDetailQueryOptions } from "../hooks/useRecipeDetails"
import { recipeListQueryOptions } from "../hooks/useRecipeList"
import { toastManager } from "../lib/toastManager"
import { useHoldAppUpdate } from "../pwa/updateHolds"
import { recipeVersions, VERSION_EXTRAS_KEYS, type RecipeVersion } from "../utils/recipeVersions"

const segment = "inline-flex min-h-9 items-center rounded-full px-3.5 text-sm font-semibold"

function hasLinkedVersion(recipe: RecipeOut): boolean {
  return Object.values(VERSION_EXTRAS_KEYS).some(key => Boolean(recipe.extras?.[key]))
}

export function DishVersionSwitch({
  entry,
  recipe,
  onSwitched,
}: {
  entry: PlanEntryOut
  recipe: RecipeOut
  onSwitched: () => void
}) {
  const queryClient = useQueryClient()
  const posthog = usePostHog()
  const recipes = useQuery({ ...recipeListQueryOptions, enabled: hasLinkedVersion(recipe) })
  const [switching, setSwitching] = useState(false)
  useHoldAppUpdate(switching, "switching a planned recipe version")
  const versions = recipeVersions(recipe, recipes.data ?? [])
  if (versions.length === 0) return null

  async function switchTo(version: RecipeVersion) {
    if (switching) return
    setSwitching(true)
    void queryClient.prefetchQuery(recipeDetailQueryOptions(version.recipeId))
    try {
      const result = await updateOneApiHouseholdsMealplansItemIdPut({
        path: { item_id: entry.id },
        body: {
          id: entry.id,
          groupId: entry.groupId,
          userId: entry.userId,
          date: entry.date,
          endDate: entry.endDate,
          entryType: entry.entryType,
          title: entry.title,
          text: entry.text,
          recipeScale: entry.recipeScale,
          recipeId: version.recipeId,
        },
      })
      if (result.error || !result.data) throw new Error("Switch failed")
      posthog.capture("planned_version_switched", { to_method: version.method })
      onSwitched()
      await queryClient.invalidateQueries({ queryKey: ["mealplan"] })
    } catch {
      toastManager.add({
        title: "Couldn't switch the recipe",
        description: "Your plan hasn't changed. Please try again.",
      })
    } finally {
      setSwitching(false)
    }
  }

  return (
    <div
      role="group"
      aria-label={`Cooking method for ${recipe.name ?? "this dish"}`}
      className="my-2 inline-flex flex-wrap items-center gap-1 rounded-full bg-gray-900 p-1"
    >
      {versions.map(version => {
        const current = version.href === null
        return (
          <button
            key={version.method}
            type="button"
            aria-pressed={current}
            disabled={switching}
            onClick={() => {
              if (!current) void switchTo(version)
            }}
            className={`${segment} transition-colors focus-visible:outline-2 focus-visible:outline-orange-400 disabled:opacity-60 ${
              current ? "bg-orange-600 text-white" : "text-gray-300 hover:bg-gray-800"
            }`}
          >
            {version.label}
          </button>
        )
      })}
    </div>
  )
}
