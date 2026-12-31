import { mdiCartPlus, mdiChevronRight } from "@mdi/js"
import { useQuery } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { createParser, useQueryState } from "nuqs"
import { type ReactNode, useState } from "react"

import type { PlanEntryOut } from "../api/generated/types.gen"
import { useFirstDayOfWeek } from "../hooks/useFirstDayOfWeek"
import { mealPlanQueryOptions, todayIsoDateString, toIsoDateString } from "../hooks/useMealPlan"
import { usePersistentDraft } from "../hooks/usePersistentDraft"
import { parsePlanDate } from "../utils/navigation"
import { slotId } from "../utils/planOrder"
import {
  daySlot,
  type PlanSlot,
  slotDates,
  slotLabel,
  weekContaining,
  weekSlot,
} from "../utils/planWeeks"
import { useWeather } from "../weather/useWeather"
import { Icon } from "./Icon"
import { LazyBuildShoppingListDialog } from "./LazyDialogs"
import { MealPlanDayWeather, MealPlanWeatherStatus } from "./MealPlanWeather"
import { MealStory } from "./MealStory"
import { PlanBoard } from "./PlanBoard"
import { PlannedMealDialog, type PlannedMealTarget } from "./PlannedMealDialog"

const planDateParser = createParser({ parse: parsePlanDate, serialize: value => value })

const dateLabel = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${date}T00:00:00`).toLocaleDateString("en-GB", options)
const lastDay = (entry: PlanEntryOut) => entry.endDate ?? entry.date
const controlClass =
  "inline-flex min-h-11 items-center justify-center rounded-full bg-gray-800 px-4 py-2 text-sm font-medium text-gray-300 transition-colors hover:bg-gray-700"

export function WeeklyMealPlan() {
  const navigate = useNavigate()
  const weather = useWeather()
  const [startDate, setStartDate] = useQueryState(
    "date",
    planDateParser.withDefault(todayIsoDateString()).withOptions({ history: "push" })
  )
  const [editing, setEditing, closeEditing] = usePersistentDraft<PlannedMealTarget | null>(
    "meal-plan:open:week",
    null
  )
  const [shopping, setShopping] = useState(false)
  const [recentOpen, setRecentOpen] = useState(false)
  const [chooseDate, setChooseDate] = useState(false)
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = new Date(`${startDate}T00:00:00`)
    date.setDate(date.getDate() + i)
    return toIsoDateString(date)
  })
  const plan = useQuery(mealPlanQueryOptions(startDate, days[6]))
  const today = todayIsoDateString()
  const firstDayOfWeek = useFirstDayOfWeek()
  const weekStarts = new Set([
    ...(firstDayOfWeek === undefined ? [] : [weekContaining(startDate, firstDayOfWeek).date]),
    ...(plan.data ?? []).flatMap(entry => (entry.endDate ? [entry.date] : [])),
  ])
  const slots = [...[...weekStarts].sort().map(weekSlot), ...days.map(daySlot)]
  function shiftDays(amount: number) {
    const date = new Date(`${startDate}T00:00:00`)
    date.setDate(date.getDate() + amount)
    void setStartDate(toIsoDateString(date))
  }
  return (
    <main className="bg-gray-950 text-gray-100">
      <div className="mx-auto max-w-6xl px-6 py-4 md:px-10">
        <div className="flex flex-wrap items-end justify-between gap-5">
          <div>
            <p className="mb-1 text-xs font-semibold tracking-widest text-orange-400 uppercase">
              At your table
            </p>
            <h1 className="font-serif text-3xl leading-tight font-bold md:text-4xl">
              Meals coming up
            </h1>
          </div>
          <button
            type="button"
            aria-label="Build shopping list"
            title="Build shopping list"
            className={`${controlClass} gap-2 max-sm:px-3`}
            onClick={() => setShopping(true)}
          >
            <Icon path={mdiCartPlus} size={0.75} className="text-orange-400" aria-hidden={true} />
            <span>Build shopping list</span>
          </button>
        </div>
        <div
          className="mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-2"
          role="group"
          aria-label="Choose dates"
        >
          <p className="text-sm text-gray-400" aria-live="polite">
            {dateLabel(startDate, { day: "numeric", month: "short" })} –{" "}
            {dateLabel(days[6], { day: "numeric", month: "short", year: "numeric" })}
          </p>
          <div className="flex flex-wrap items-center gap-4 text-sm text-gray-400">
            {startDate !== todayIsoDateString() && (
              <button
                type="button"
                className="min-h-11 hover:text-white"
                onClick={() => setStartDate(todayIsoDateString())}
              >
                Back to today
              </button>
            )}
            <button
              type="button"
              className="inline-flex min-h-11 items-center gap-1 hover:text-white"
              onClick={() => shiftDays(7)}
            >
              Next week <Icon path={mdiChevronRight} size={0.75} aria-hidden={true} />
            </button>
            <button
              type="button"
              className="min-h-11 hover:text-white"
              aria-expanded={chooseDate}
              onClick={() => setChooseDate(!chooseDate)}
            >
              Choose another date…
            </button>
          </div>
          {chooseDate && (
            <label className="flex w-full items-center gap-3 pb-2 text-sm text-gray-400">
              Start date
              <input
                type="date"
                required
                value={startDate}
                onChange={e => {
                  if (e.target.value) {
                    void setStartDate(e.target.value)
                    setChooseDate(false)
                  }
                }}
                className="min-h-11 rounded-lg border border-gray-800 bg-gray-900 p-2 text-base text-gray-200"
              />
            </label>
          )}
        </div>
        <div className="mb-1">
          <button
            type="button"
            aria-expanded={recentOpen}
            aria-controls="recent-meals"
            onClick={() => setRecentOpen(!recentOpen)}
            className="flex min-h-11 w-full items-center gap-2 text-left text-sm text-gray-400 hover:text-white"
          >
            Recent meals <span className="text-xs text-gray-500">· Previous 7 days</span>
            <Icon
              path={mdiChevronRight}
              size={0.75}
              className={recentOpen ? "rotate-90" : ""}
              aria-hidden={true}
            />
          </button>
          <div id="recent-meals">
            {recentOpen && (
              <RecentMeals onEdit={entry => setEditing({ date: entry.date, entryId: entry.id })} />
            )}
          </div>
        </div>
        {plan.isPending ? (
          <div role="status" className="animate-pulse py-12 text-gray-400">
            Loading meals for the week…
          </div>
        ) : plan.isError ? (
          <div role="alert" className="py-12">
            <p>Couldn't load your meal plan.</p>
            <button type="button" onClick={() => plan.refetch()} className={`${controlClass} mt-4`}>
              Try again
            </button>
          </div>
        ) : (
          <PlanBoard
            range={{ start: startDate, end: days[6] }}
            slots={slots}
            entries={plan.data}
            today={today}
            onEdit={entry => setEditing({ date: entry.date, entryId: entry.id })}
            renderSlot={(slot, meals, count) => (
              <PlanSlotSection
                key={slotId(slot)}
                slot={slot}
                today={today}
                count={count}
                weather={
                  !slot.endDate && (
                    <MealPlanDayWeather
                      forecast={weather.snapshot?.days.find(day => day.date === slot.date)}
                      available={Boolean(weather.snapshot)}
                    />
                  )
                }
                onAdd={() => setEditing({ date: slot.date, ...(slot.endDate && { week: true }) })}
              >
                {meals}
              </PlanSlotSection>
            )}
          />
        )}
        <MealPlanWeatherStatus weather={weather} />
      </div>
      {editing && <PlannedMealDialog {...editing} onClose={closeEditing} />}
      {shopping && (
        <LazyBuildShoppingListDialog
          open
          onClose={() => setShopping(false)}
          onBuilt={({ listId, partial }) => {
            setShopping(false)
            void navigate({
              to: "/shopping",
              search: { list: listId, ...(partial ? { partial: true } : {}) },
            })
          }}
        />
      )}
    </main>
  )
}

function PlanSlotSection({
  slot,
  today,
  count,
  weather,
  onAdd,
  children,
}: {
  slot: PlanSlot
  today: string
  count: number
  weather: ReactNode
  onAdd: () => void
  children: ReactNode
}) {
  const label = slotLabel(slot, today)
  const isWeek = slot.endDate !== null
  const addLabel = isWeek
    ? `Add a meal for ${label.charAt(0).toLowerCase()}${label.slice(1)}`
    : `${count > 0 ? "Add another dish" : "Add meal"} for ${label}`
  return (
    <section
      aria-label={label}
      className="grid gap-3 border-t border-gray-800 py-4 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-x-8"
    >
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-sm font-semibold tracking-widest text-gray-400 uppercase">
          {isWeek ? label : dateLabel(slot.date, { weekday: "short" })}
        </h2>
        {(!isWeek || !label.endsWith(slotDates(slot))) && (
          <p className="text-sm text-gray-300">{slotDates(slot)}</p>
        )}
        {!isWeek && slot.date === today && <p className="text-xs text-orange-400">Today</p>}
      </div>
      {weather && (
        <div className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">{weather}</div>
      )}
      <div className="min-w-0 lg:col-start-1">
        {children}
        <button
          type="button"
          onClick={onAdd}
          className="min-h-11 text-sm text-orange-400 hover:text-orange-300"
          aria-label={addLabel}
        >
          {isWeek ? "+ Add a meal for any day" : count > 0 ? "+ Add another dish" : "+ Add meal"}
        </button>
      </div>
    </section>
  )
}

function RecentMeals({ onEdit }: { onEdit: (entry: PlanEntryOut) => void }) {
  const today = todayIsoDateString()
  const start = new Date(`${today}T00:00:00`)
  start.setDate(start.getDate() - 7)
  const end = new Date(`${today}T00:00:00`)
  end.setDate(end.getDate() - 1)
  const recent = useQuery(mealPlanQueryOptions(toIsoDateString(start), toIsoDateString(end)))
  if (recent.isPending)
    return (
      <p role="status" className="py-4 text-sm text-gray-400">
        Loading recent meals…
      </p>
    )
  if (recent.isError)
    return (
      <div role="alert" className="py-4 text-sm text-gray-400">
        Couldn't load recent meals.{" "}
        <button type="button" onClick={() => recent.refetch()} className="min-h-11 underline">
          Try again
        </button>
      </div>
    )
  const entries = recent.data
    .filter(
      entry => lastDay(entry) >= toIsoDateString(start) && lastDay(entry) <= toIsoDateString(end)
    )
    .sort((a, b) => lastDay(b).localeCompare(lastDay(a)))
  return (
    <div className="pb-5">
      <p className="mb-4 text-sm text-gray-400">
        Plans changed? Open a recipe to cook it, or adjust its planned day.
      </p>
      {entries.length ? (
        <div className="grid gap-5 lg:grid-cols-2">
          {entries.map(entry => (
            <div key={entry.id}>
              <p className="mb-2 text-xs text-gray-400">
                {entry.endDate
                  ? `Week of ${dateLabel(entry.date, { day: "numeric", month: "short" })}`
                  : dateLabel(entry.date, { weekday: "short", day: "numeric", month: "short" })}
              </p>
              <MealStory entry={entry} onEdit={() => onEdit(entry)} />
            </div>
          ))}
        </div>
      ) : (
        <p className="text-sm text-gray-500">No meals planned in the previous seven days.</p>
      )}
    </div>
  )
}
