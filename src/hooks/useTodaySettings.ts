import type { PlanEntryType } from "../api/generated/types.gen"
import { useCookingStorage } from "./useCookingStorage"

export type MealSettings = { eatAt?: string; headStarts?: Record<string, number> }

type MealSettingsByType = Partial<Record<PlanEntryType, MealSettings>>

type StoredToday = { date: string; meals: MealSettingsByType }

export function useTodaySettings(date: string) {
  const [stored, setStored] = useCookingStorage<StoredToday | null>("today", null)
  const meals: MealSettingsByType = stored?.date === date ? stored.meals : {}

  function updateMeal(meal: PlanEntryType, changes: MealSettings) {
    setStored(previous => {
      const current = previous?.date === date ? previous.meals : {}
      return { date, meals: { ...current, [meal]: { ...current[meal], ...changes } } }
    })
  }

  return { meals, updateMeal }
}
