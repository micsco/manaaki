import { queryOptions, useQuery } from "@tanstack/react-query"

import { getHouseholdPreferencesApiHouseholdsPreferencesGet } from "../api/generated/sdk.gen"

export const householdPreferencesQueryOptions = queryOptions({
  queryKey: ["household", "preferences"],
  queryFn: async () => {
    const { data } = await getHouseholdPreferencesApiHouseholdsPreferencesGet()
    if (!data) throw new Error("Could not load household preferences")
    return data
  },
  staleTime: 60 * 60_000,
})

export function useFirstDayOfWeek(): number | undefined {
  return useQuery(householdPreferencesQueryOptions).data?.firstDayOfWeek
}
