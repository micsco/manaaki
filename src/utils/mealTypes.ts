import type { PlanEntryType } from "../api/generated/types.gen"

export const mealTypes: PlanEntryType[] = [
  "breakfast",
  "lunch",
  "dinner",
  "side",
  "snack",
  "drink",
  "dessert",
]

export function mealTypeName(type: PlanEntryType): string {
  return type.charAt(0).toUpperCase() + type.slice(1)
}
