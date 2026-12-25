import { useState } from "react"

import type { PlanEntryType, ReadPlanEntry, RecipeOutput } from "../api/generated/types.gen"
import { usePostHog } from "../contexts/AnalyticsContext"
import { toIsoDateString } from "../hooks/useMealPlan"
import { useRecipeDetails } from "../hooks/useRecipeDetails"
import type { MealSettings } from "../hooks/useTodaySettings"
import { householdAppliance } from "../utils/householdAppliances"
import {
  addMinutes,
  applianceClashes,
  byStartTime,
  clockTimeOn,
  defaultEatAt,
  dishTiming,
  finishIfStartedNow,
  isClockTime,
  nextToStart,
  type ApplianceClash,
  type ApplianceDish,
  type DishTiming,
} from "../utils/mealTiming"
import { mealTypeName } from "../utils/mealTypes"
import { ovenTemperatures } from "../utils/ovenTemperature"
import { formatMinutes, recipeTimes, recipeWaitingNote } from "../utils/recipe"
import { COOKING_METHOD_LABELS, cookingMethod } from "../utils/recipeVersions"
import { DishVersionSwitch } from "./DishVersionSwitch"
import { entryTitle } from "./MealPlanEntryCard"
import { MealStory } from "./MealStory"

type TodayDish = ApplianceDish &
  DishTiming & {
    name: string
    entry: ReadPlanEntry
    detail: RecipeOutput | undefined
    headStart: number
    waitingNote: string | null
  }

function clock(date: Date): string {
  return date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
}

function startLabel(startsAt: Date, today: string): string {
  if (toIsoDateString(startsAt) === today) return clock(startsAt)
  return `${startsAt.toLocaleDateString("en-GB", { weekday: "short" })} ${clock(startsAt)}`
}

function buildDish(
  entry: ReadPlanEntry,
  detail: RecipeOutput | undefined,
  eatAt: Date,
  headStart: number
): TodayDish {
  const readyAt = addMinutes(eatAt, -headStart)
  const waitingNote = recipeWaitingNote(detail?.extras)
  const timing = entry.recipe
    ? dishTiming(entry.recipe, readyAt, waitingNote)
    : { startsAt: null, readyAt, cooking: null }
  const method = entry.recipe ? cookingMethod(detail ?? entry.recipe) : null
  const temperatures =
    method === "oven"
      ? ovenTemperatures((detail?.recipeInstructions ?? []).map(step => step.text))
      : []
  return {
    ...timing,
    id: entry.id,
    name: entryTitle(entry),
    entry,
    detail,
    headStart,
    waitingNote,
    temperatures,
    appliance: method === "oven" && temperatures.length === 0 ? null : method,
  }
}

function dishSummary({ entry: { recipe }, waitingNote }: TodayDish): string {
  if (!recipe) return ""
  const { prep, cook } = recipeTimes(recipe)
  return [
    prep && `${prep} prep`,
    cook && `${cook} cook`,
    waitingNote,
    recipe.recipeServings && `serves ${recipe.recipeServings}`,
  ]
    .filter(Boolean)
    .join(" · ")
}

function temperatureText(temperatures: number[]): string {
  return temperatures.map(temperature => `${temperature}°C`).join(" then ")
}

function EatAtField({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (value: string) => void
}) {
  const [typed, setTyped] = useState<string | null>(null)
  return (
    <label className="flex items-center gap-3 text-sm text-gray-400">
      Eat at
      <input
        type="time"
        aria-label={`Eat at, for ${label}`}
        value={typed ?? value}
        onChange={event => {
          setTyped(event.target.value)
          if (isClockTime(event.target.value)) onChange(event.target.value)
        }}
        onBlur={() => setTyped(null)}
        className="min-h-11 rounded-lg border border-gray-700 bg-gray-900 px-3 py-2 text-base font-semibold text-gray-100 tabular-nums focus-visible:outline-2 focus-visible:outline-orange-400"
      />
    </label>
  )
}

function NextStart({ dishes, now }: { dishes: TodayDish[]; now: Date }) {
  const next = nextToStart(dishes, now)
  if (!next) return null
  return (
    <p className="mt-1 text-sm text-gray-300">
      {next.minutesAway <= 0
        ? `Start ${next.dish.name} now.`
        : `Next: ${next.dish.name} at ${startLabel(next.startsAt, toIsoDateString(now))}, in ${formatMinutes(next.minutesAway)}.`}
    </p>
  )
}

function ApplianceClashNotice({
  clash,
  onMoveEarlier,
}: {
  clash: ApplianceClash<TodayDish>
  onMoveEarlier: (dish: TodayDish, minutes: number) => void
}) {
  const { appliance, earlier, later, overlap, headStart } = clash
  const name = COOKING_METHOD_LABELS[appliance].toLowerCase()
  const sharing = householdAppliance(appliance)?.sharing
  return (
    <div className="mt-4 rounded-xl border border-amber-800 bg-amber-950 p-4 text-sm leading-relaxed text-amber-200">
      <p className="font-semibold text-amber-100">
        One {name}, two {appliance === "oven" ? "temperatures" : "dishes"}
      </p>
      <p>
        Both need the {name} from about {clock(overlap.from)} to {clock(overlap.until)}:
      </p>
      <ul className="list-disc pl-5">
        {[earlier, later].map(dish => (
          <li key={dish.id}>
            {[dish.name, temperatureText(dish.temperatures)].filter(Boolean).join(", ")}
          </li>
        ))}
      </ul>
      {sharing && <p className="mt-1">{sharing}</p>}
      {headStart !== null && (
        <button
          type="button"
          onClick={() => onMoveEarlier(earlier, headStart)}
          className="mt-3 min-h-11 rounded-full bg-amber-200 px-4 py-2 text-left font-medium text-amber-950 hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200"
        >
          Start {earlier.name} {headStart} minutes earlier
        </button>
      )}
    </div>
  )
}

function DishTimingDetails({
  dish,
  now,
  onResetHeadStart,
}: {
  dish: TodayDish
  now: Date
  onResetHeadStart: () => void
}) {
  const lateFinish = finishIfStartedNow(dish, now)
  return (
    <div className="mb-2 text-sm leading-relaxed text-gray-400">
      <p>{dishSummary(dish)}</p>
      {dish.detail && (
        <DishVersionSwitch entry={dish.entry} recipe={dish.detail} onSwitched={onResetHeadStart} />
      )}
      {lateFinish && <p>Not started? It would be ready at {clock(lateFinish)}.</p>}
      {dish.headStart > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 text-amber-200">
          <p>
            Ready at {clock(dish.readyAt)}, {dish.headStart} minutes before you eat.
          </p>
          <button
            type="button"
            onClick={onResetHeadStart}
            aria-label={`Undo the earlier start for ${dish.name}`}
            className="min-h-11 underline underline-offset-4 hover:text-amber-100"
          >
            Undo
          </button>
        </div>
      )}
    </div>
  )
}

function DishRow({
  dish,
  now,
  isNext,
  onEdit,
  onResetHeadStart,
}: {
  dish: TodayDish
  now: Date
  isNext: boolean
  onEdit: () => void
  onResetHeadStart: () => void
}) {
  return (
    <li className="grid gap-3 border-t border-gray-800 py-5 sm:grid-cols-[7rem_minmax(0,1fr)] sm:gap-x-6">
      {dish.startsAt ? (
        <p className="flex items-baseline gap-2 sm:block">
          <span className="text-xs font-semibold tracking-widest text-gray-400 uppercase sm:block">
            Start
          </span>
          <time
            dateTime={dish.startsAt.toISOString()}
            className={`text-2xl font-semibold tabular-nums ${isNext ? "text-orange-400" : "text-gray-100"}`}
          >
            {startLabel(dish.startsAt, toIsoDateString(now))}
          </time>
        </p>
      ) : (
        <p className="text-sm text-gray-400">
          {dish.entry.recipe ? "No cooking time on this recipe" : "Any time"}
        </p>
      )}
      <MealStory
        entry={dish.entry}
        onEdit={onEdit}
        timing={<DishTimingDetails dish={dish} now={now} onResetHeadStart={onResetHeadStart} />}
      />
    </li>
  )
}

export function TodayMeal({
  meal,
  entries,
  date,
  now,
  settings,
  onSettingsChange,
  onEdit,
  onAddDish,
}: {
  meal: PlanEntryType
  entries: ReadPlanEntry[]
  date: string
  now: Date
  settings: MealSettings
  onSettingsChange: (changes: MealSettings) => void
  onEdit: (entry: ReadPlanEntry) => void
  onAddDish: () => void
}) {
  const posthog = usePostHog()
  const { details, failed } = useRecipeDetails(
    entries.flatMap(entry => (entry.recipe?.id ? [entry.recipe.id] : []))
  )
  const name = mealTypeName(meal)
  const eatAtTime = isClockTime(settings.eatAt) ? settings.eatAt : defaultEatAt(meal)
  const eatAt = clockTimeOn(date, eatAtTime)
  const headStarts = settings.headStarts ?? {}
  const dishes = entries
    .map(entry =>
      buildDish(entry, details.get(entry.recipe?.id ?? ""), eatAt, headStarts[entry.id] ?? 0)
    )
    .sort(byStartTime)
  const next = nextToStart(dishes, now)

  function moveEarlier(dish: TodayDish, minutes: number) {
    posthog.capture("dish_start_moved_earlier", { meal, minutes })
    onSettingsChange({ headStarts: { ...headStarts, [dish.id]: dish.headStart + minutes } })
  }

  return (
    <section aria-labelledby={`today-${meal}`} className="mt-6">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <h2 id={`today-${meal}`} className="font-serif text-2xl font-bold text-gray-100">
          {name}
        </h2>
        <EatAtField
          label={name.toLowerCase()}
          value={eatAtTime}
          onChange={value => onSettingsChange({ eatAt: value })}
        />
      </div>
      <NextStart dishes={dishes} now={now} />
      <div role="status">
        {applianceClashes(dishes).map(clash => (
          <ApplianceClashNotice
            key={`${clash.earlier.id}-${clash.later.id}`}
            clash={clash}
            onMoveEarlier={moveEarlier}
          />
        ))}
      </div>
      {failed && (
        <p className="mt-2 text-sm text-gray-400">
          Couldn't load every recipe, so oven temperatures may not be checked.
        </p>
      )}
      <ol className="mt-4">
        {dishes.map(dish => (
          <DishRow
            key={dish.id}
            dish={dish}
            now={now}
            isNext={next?.dish === dish}
            onEdit={() => onEdit(dish.entry)}
            onResetHeadStart={() =>
              onSettingsChange({ headStarts: { ...headStarts, [dish.id]: 0 } })
            }
          />
        ))}
      </ol>
      <button
        type="button"
        onClick={onAddDish}
        aria-label={`Add a dish to ${name.toLowerCase()}`}
        className="min-h-11 text-sm text-orange-400 hover:text-orange-300"
      >
        + Add a dish
      </button>
    </section>
  )
}
