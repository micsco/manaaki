import { useQuery } from "@tanstack/react-query"
import { Link, useHydrated } from "@tanstack/react-router"
import type { ReactNode } from "react"

import type { PlanEntryOut } from "../api/generated/types.gen"
import { mealPlanQueryOptions, toIsoDateString } from "../hooks/useMealPlan"
import { useNow } from "../hooks/useNow"
import { usePersistentDraft } from "../hooks/usePersistentDraft"
import { useTodaySettings } from "../hooks/useTodaySettings"
import { groupIntoMeals } from "../utils/mealTiming"
import { entryTitle } from "./MealPlanEntryCard"
import { PlannedMealDialog, type PlannedMealTarget } from "./PlannedMealDialog"
import { TodayMeal } from "./TodayMeal"

const primaryClass =
  "inline-flex min-h-11 items-center rounded-full bg-orange-600 px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-orange-500"
const secondaryClass =
  "inline-flex min-h-11 items-center rounded-full bg-gray-800 px-4 py-2 text-sm font-medium text-gray-300 transition-colors hover:bg-gray-700"

function weekEnd(date: string): string {
  const end = new Date(`${date}T00:00:00`)
  end.setDate(end.getDate() + 6)
  return toIsoDateString(end)
}

function LoadingMeals() {
  return (
    <div role="status" className="animate-pulse py-12 text-gray-400">
      Loading today's meals…
    </div>
  )
}

function NothingPlanned({
  upcoming,
  onAdd,
}: {
  upcoming: PlanEntryOut | undefined
  onAdd: () => void
}) {
  return (
    <div className="mt-6 border-t border-gray-800 py-8">
      <p className="text-lg text-gray-200">Nothing is planned for today.</p>
      {upcoming && (
        <p className="mt-1 text-sm text-gray-400">
          Next up: {entryTitle(upcoming)} on{" "}
          {new Date(`${upcoming.date}T00:00:00`).toLocaleDateString("en-GB", { weekday: "long" })}.
        </p>
      )}
      <div className="mt-5 flex flex-wrap gap-3">
        <button type="button" onClick={onAdd} className={primaryClass}>
          Add a meal
        </button>
        <Link to="/plan" className={secondaryClass}>
          See the week
        </Link>
      </div>
    </div>
  )
}

function TodayFrame({ date, children }: { date?: string; children: ReactNode }) {
  return (
    <main className="bg-gray-950 text-gray-100">
      <div className="mx-auto max-w-4xl px-6 py-4 pb-10 md:px-10">
        <p className="mb-1 min-h-4 text-xs font-semibold tracking-widest text-orange-400 uppercase">
          {date &&
            new Date(`${date}T00:00:00`).toLocaleDateString("en-GB", {
              weekday: "long",
              day: "numeric",
              month: "long",
            })}
        </p>
        <h1 className="font-serif text-3xl leading-tight font-bold md:text-4xl">
          On the table today
        </h1>
        {children}
      </div>
    </main>
  )
}

function TodayPlan() {
  const now = useNow()
  const today = toIsoDateString(now)
  const plan = useQuery(mealPlanQueryOptions(today, weekEnd(today)))
  const { meals: settings, updateMeal } = useTodaySettings(today)
  const [editing, setEditing, closeEditing] = usePersistentDraft<PlannedMealTarget | null>(
    "meal-plan:open:today",
    null
  )
  const meals = groupIntoMeals(
    (plan.data ?? []).filter(entry => entry.date === today && !entry.endDate)
  )

  return (
    <TodayFrame date={today}>
      {plan.isPending ? (
        <LoadingMeals />
      ) : plan.isError ? (
        <div role="alert" className="py-12">
          <p>Couldn't load today's meals.</p>
          <button type="button" onClick={() => plan.refetch()} className={`${secondaryClass} mt-4`}>
            Try again
          </button>
        </div>
      ) : meals.length === 0 ? (
        <NothingPlanned
          upcoming={plan.data.find(entry => entry.date > today && !entry.endDate)}
          onAdd={() => setEditing({ date: today })}
        />
      ) : (
        meals.map(({ meal, entries }) => (
          <TodayMeal
            key={meal}
            meal={meal}
            entries={entries}
            date={today}
            now={now}
            settings={settings[meal] ?? {}}
            onSettingsChange={changes => updateMeal(meal, changes)}
            onEdit={entry => setEditing({ date: entry.date, entryId: entry.id })}
            onAddDish={() => setEditing({ date: today, mealType: meal })}
          />
        ))
      )}
      {editing && <PlannedMealDialog {...editing} onClose={closeEditing} />}
    </TodayFrame>
  )
}

export function TodayMeals() {
  const hydrated = useHydrated()
  if (!hydrated)
    return (
      <TodayFrame>
        <LoadingMeals />
      </TodayFrame>
    )
  return <TodayPlan />
}
