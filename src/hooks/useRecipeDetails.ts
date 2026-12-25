import { queryOptions, useQueries } from "@tanstack/react-query"

import { getOneApiRecipesSlugGet } from "../api/generated/sdk.gen"
import type { RecipeOutput } from "../api/generated/types.gen"
import { liveQueryOptions } from "../lib/liveQueryOptions"

export function recipeDetailQueryOptions(id: string) {
  return queryOptions({
    queryKey: ["recipe", id],
    queryFn: async (): Promise<RecipeOutput> => {
      const response = await getOneApiRecipesSlugGet({ path: { slug: id } })
      if (!response.data) throw new Error("Failed to load recipe")
      return response.data
    },
    staleTime: liveQueryOptions.staleTime,
  })
}

export function useRecipeDetails(ids: string[]) {
  const unique = [...new Set(ids)]
  const results = useQueries({ queries: unique.map(id => recipeDetailQueryOptions(id)) })
  return {
    details: new Map(unique.map((id, index) => [id, results[index].data])),
    failed: results.some(result => result.isError),
  }
}
