import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect } from "react"

import type { PlanEntryType, ReadPlanEntry } from "../api/generated/types.gen"
import { mealPlanQueryOptions } from "../hooks/useMealPlan"
import { LazyMealPlanDialog } from "./LazyDialogs"

export type PlannedMealTarget = { date: string; entryId?: number; mealType?: PlanEntryType }

export function PlannedMealDialog({
  date,
  entryId,
  mealType,
  onClose,
}: PlannedMealTarget & { onClose: () => void }) {
  const queryClient = useQueryClient()
  const day = useQuery({ ...mealPlanQueryOptions(date, date), enabled: entryId !== undefined })
  const entry = day.data
    ? day.data.find(item => item.id === entryId)
    : queryClient
        .getQueriesData<ReadPlanEntry[]>({ queryKey: ["mealplan"] })
        .flatMap(([, entries]) => entries ?? [])
        .find(item => item.id === entryId)
  const missing = entryId !== undefined && !day.isPending && !entry
  useEffect(() => {
    if (missing) onClose()
  }, [missing, onClose])
  if (entryId === undefined)
    return <LazyMealPlanDialog date={date} mealType={mealType} onClose={onClose} />
  if (!entry) return null
  return <LazyMealPlanDialog date={date} entry={entry} onClose={onClose} />
}
