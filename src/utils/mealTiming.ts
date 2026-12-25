import type { PlanEntryType } from "../api/generated/types.gen"
import { mealTypes } from "./mealTypes"
import { needDifferentOvenTemperatures } from "./ovenTemperature"
import {
  recipeCookMinutes,
  recipeHandsOnMinutes,
  recipeTotalMinutes,
  type TimedRecipe,
} from "./recipe"
import type { CookingMethod } from "./recipeVersions"
import { parseDurationToSeconds } from "./timer"

const MINUTE_MS = 60_000
const HEAD_START_STEP = 5
const MAX_HEAD_START = 90
const START_NOW_MINUTES = 10

const MAIN_MEALS: PlanEntryType[] = ["dinner", "lunch", "breakfast"]
const SERVED_WITH_A_MEAL = new Set<PlanEntryType>(["side", "drink", "dessert"])

const DEFAULT_EAT_AT: Partial<Record<PlanEntryType, string>> = {
  breakfast: "08:00",
  lunch: "12:30",
  snack: "15:30",
}
const DEFAULT_DINNER = "19:00"

export type TimeSpan = { from: Date; until: Date }

export type DishTiming = { startsAt: Date | null; readyAt: Date; cooking: TimeSpan | null }

export type ApplianceDish = {
  id: number
  appliance: CookingMethod | null
  temperatures: number[]
  cooking: TimeSpan | null
}

export type ApplianceClash<T extends ApplianceDish> = {
  appliance: CookingMethod
  earlier: T
  later: T
  overlap: TimeSpan
  headStart: number | null
}

export type StartingDish = { startsAt: Date | null }

export function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * MINUTE_MS)
}

export function minutesBetween(from: Date, until: Date): number {
  return Math.ceil((until.getTime() - from.getTime()) / MINUTE_MS)
}

export function defaultEatAt(meal: PlanEntryType): string {
  return DEFAULT_EAT_AT[meal] ?? DEFAULT_DINNER
}

export function isClockTime(value: string | undefined): value is string {
  return value !== undefined && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
}

export function clockTimeOn(date: string, time: string): Date {
  return new Date(`${date}T${time}:00`)
}

export function groupIntoMeals<T extends { entryType?: PlanEntryType }>(
  entries: T[]
): { meal: PlanEntryType; entries: T[] }[] {
  const typeOf = (entry: T) => entry.entryType ?? "dinner"
  const main = MAIN_MEALS.find(meal => entries.some(entry => typeOf(entry) === meal))
  const mealOf = (entry: T) =>
    main && SERVED_WITH_A_MEAL.has(typeOf(entry)) ? main : typeOf(entry)
  return mealTypes.flatMap(meal => {
    const served = entries.filter(entry => mealOf(entry) === meal)
    return served.length > 0 ? [{ meal, entries: served }] : []
  })
}

function restingMinutes(note: string | null, waiting: number): number {
  if (!note || waiting <= 0) return 0
  const stages = note.split(/[;,]/)
  const last = stages[stages.length - 1]
  if (!/\b(?:rest|cool|stand)\b/i.test(last)) return 0
  if (stages.length === 1) return waiting
  return Math.min(waiting, Math.round((parseDurationToSeconds(last) ?? 0) / 60))
}

export function dishTiming(
  recipe: TimedRecipe,
  readyAt: Date,
  waitingNote: string | null
): DishTiming {
  const total = recipeTotalMinutes(recipe)
  const cook = recipeCookMinutes(recipe)
  const waiting = total === null ? 0 : total - (recipeHandsOnMinutes(recipe) ?? 0) - (cook ?? 0)
  const cookedBy = addMinutes(readyAt, -restingMinutes(waitingNote, waiting))
  return {
    startsAt: total === null ? null : addMinutes(readyAt, -total),
    readyAt,
    cooking: cook === null ? null : { from: addMinutes(cookedBy, -cook), until: cookedBy },
  }
}

export function byStartTime(a: StartingDish, b: StartingDish): number {
  if (!a.startsAt || !b.startsAt) return Number(!a.startsAt) - Number(!b.startsAt)
  return a.startsAt.getTime() - b.startsAt.getTime()
}

function neededHeadStart(earlier: TimeSpan, later: TimeSpan): number | null {
  const minutes = minutesBetween(later.from, earlier.until)
  const rounded = Math.ceil(minutes / HEAD_START_STEP) * HEAD_START_STEP
  return rounded <= MAX_HEAD_START ? rounded : null
}

function cannotShare(first: ApplianceDish, second: ApplianceDish): boolean {
  if (first.appliance !== second.appliance) return false
  return (
    first.appliance !== "oven" ||
    needDifferentOvenTemperatures(first.temperatures, second.temperatures)
  )
}

export function applianceClashes<T extends ApplianceDish>(dishes: T[]): ApplianceClash<T>[] {
  const cooked = dishes
    .flatMap(dish =>
      dish.appliance && dish.cooking
        ? [{ dish, appliance: dish.appliance, cooking: dish.cooking }]
        : []
    )
    .sort(
      (a, b) =>
        a.cooking.from.getTime() - b.cooking.from.getTime() ||
        b.cooking.until.getTime() - a.cooking.until.getTime()
    )
  return cooked.flatMap((earlier, index) =>
    cooked.slice(index + 1).flatMap(later => {
      if (later.cooking.from >= earlier.cooking.until) return []
      if (!cannotShare(earlier.dish, later.dish)) return []
      const until =
        earlier.cooking.until < later.cooking.until ? earlier.cooking.until : later.cooking.until
      return [
        {
          appliance: earlier.appliance,
          earlier: earlier.dish,
          later: later.dish,
          overlap: { from: later.cooking.from, until },
          headStart: neededHeadStart(earlier.cooking, later.cooking),
        },
      ]
    })
  )
}

export function finishIfStartedNow({ startsAt, readyAt }: DishTiming, now: Date): Date | null {
  if (!startsAt || now >= readyAt || minutesBetween(now, startsAt) > -START_NOW_MINUTES) return null
  return new Date(now.getTime() + readyAt.getTime() - startsAt.getTime())
}

export function nextToStart<T extends StartingDish>(
  dishes: T[],
  now: Date
): { dish: T; startsAt: Date; minutesAway: number } | null {
  for (const dish of [...dishes].sort(byStartTime)) {
    if (!dish.startsAt) continue
    const minutesAway = minutesBetween(now, dish.startsAt)
    if (minutesAway > -START_NOW_MINUTES) return { dish, startsAt: dish.startsAt, minutesAway }
  }
  return null
}
