import { Dialog } from "@base-ui/react/dialog"
import { mdiSilverwareForkKnife } from "@mdi/js"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useMemo, useState } from "react"

import {
  createOneApiHouseholdsMealplansPost,
  deleteOneApiHouseholdsMealplansItemIdDelete,
  updateOneApiHouseholdsMealplansItemIdPut,
} from "../api/generated/sdk.gen"
import type { PlanEntryType, PlanEntryOut } from "../api/generated/types.gen"
import { useFirstDayOfWeek } from "../hooks/useFirstDayOfWeek"
import { mealPlanQueryOptions, toIsoDateString } from "../hooks/useMealPlan"
import { usePersistentDraft } from "../hooks/usePersistentDraft"
import { recipeListQueryOptions } from "../hooks/useRecipeList"
import { toastManager } from "../lib/toastManager"
import { useHoldAppUpdate } from "../pwa/updateHolds"
import { mealTypes } from "../utils/mealTypes"
import { slotId } from "../utils/planOrder"
import {
  addDays,
  daySlot,
  slotDates,
  slotLabel,
  weekContaining,
  weekSlot,
} from "../utils/planWeeks"
import { recipeImageUrl } from "../utils/recipe"
import { weatherCondition, weatherLocation } from "../weather/forecast"
import { useWeather } from "../weather/useWeather"
import { Icon } from "./Icon"
import { entryTitle } from "./MealPlanEntryCard"
import { WeatherConditionIcon } from "./WeatherConditionIcon"

const fieldClass =
  "w-full rounded-lg border border-gray-700 bg-gray-800 p-3 text-base text-gray-100"

function focusKeepMealButton(button: HTMLButtonElement | null) {
  button?.focus()
}

type MealPlanForm = {
  date: string
  week: boolean
  type: PlanEntryType
  selected: string
  search: string
  noteOnly: boolean
  title: string
  text: string
  customDate: boolean
  otherMeal: boolean
}

function mealPlanDraftKey(entry?: PlanEntryOut, recipe?: { id: string }) {
  if (entry) return `meal-plan:entry:${entry.id}`
  if (recipe) return `meal-plan:recipe:${recipe.id}`
  return "meal-plan:new"
}

function entryFingerprint(entry: PlanEntryOut) {
  return JSON.stringify([
    entry.date,
    entry.endDate ?? null,
    entry.entryType ?? null,
    entry.recipeId ?? entry.recipe?.id ?? null,
    entry.title ?? "",
    entry.text ?? "",
  ])
}

export function MealPlanDialog({
  date: initialDate,
  recipe,
  entry,
  mealType,
  week: addToWeek = false,
  onClose,
}: {
  date: string
  week?: boolean
  recipe?: { id: string; name?: string | null }
  entry?: PlanEntryOut
  mealType?: PlanEntryType
  onClose: () => void
}) {
  const qc = useQueryClient()
  const weather = useWeather()
  const [quickDays] = useState(() =>
    Array.from({ length: 7 }, (_, offset) => {
      const day = new Date()
      day.setDate(day.getDate() + offset)
      return {
        date: toIsoDateString(day),
        label:
          offset === 0
            ? "Today"
            : offset === 1
              ? "Tomorrow"
              : day.toLocaleDateString("en-GB", { weekday: "short" }),
        detail: day.toLocaleDateString("en-GB", { day: "numeric", month: "short" }),
        fullLabel: day.toLocaleDateString("en-GB", {
          weekday: "long",
          day: "numeric",
          month: "long",
        }),
      }
    })
  )
  const initialType = entry?.entryType ?? mealType ?? "dinner"
  const initialWeek = entry ? Boolean(entry.endDate) : addToWeek
  const initialSelected = recipe?.id ?? entry?.recipeId ?? entry?.recipe?.id ?? ""
  const initialNoteOnly = Boolean(entry && !entry.recipeId && !entry.recipe)
  const initialTitle = entry?.title ?? ""
  const initialText = entry?.text ?? ""
  const initialForm = useMemo<MealPlanForm>(
    () => ({
      date: initialDate,
      week: initialWeek,
      type: initialType,
      selected: initialSelected,
      search: "",
      noteOnly: initialNoteOnly,
      title: initialTitle,
      text: initialText,
      customDate: !initialWeek && !quickDays.some(day => day.date === initialDate),
      otherMeal: !["lunch", "dinner"].includes(initialType),
    }),
    [
      initialDate,
      initialWeek,
      initialType,
      initialSelected,
      initialNoteOnly,
      initialTitle,
      initialText,
      quickDays,
    ]
  )
  const [form, setForm, clearForm] = usePersistentDraft(
    mealPlanDraftKey(entry, recipe),
    initialForm,
    {
      base: entry
        ? entryFingerprint(entry)
        : [initialDate, initialWeek && "week", mealType].filter(Boolean).join(":"),
    }
  )
  const { date, week, type, selected, search, noteOnly, title, text, customDate, otherMeal } = form
  function updateForm(changes: Partial<MealPlanForm>) {
    setForm(previous => ({ ...previous, ...changes }))
  }
  const [confirmingRemoval, setConfirmingRemoval] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useHoldAppUpdate(saving || removing, "saving meal plan")
  const plan = useQuery({ ...mealPlanQueryOptions(date, date), enabled: Boolean(date) })
  const weekPlan = useQuery(mealPlanQueryOptions(quickDays[0].date, quickDays[6].date))
  const slot = week ? weekSlot(date) : daySlot(date)
  const today = quickDays[0].date
  const firstDayOfWeek = useFirstDayOfWeek()
  const weekStarts = new Set([
    ...(firstDayOfWeek === undefined
      ? []
      : [today, addDays(today, 7)].map(day => weekContaining(day, firstDayOfWeek).date)),
    ...(initialWeek ? [initialDate] : []),
  ])
  const selectedForecast = week ? undefined : weather.snapshot?.days.find(day => day.date === date)
  const recipes = useQuery({ ...recipeListQueryOptions, enabled: !recipe && !entry && !noteOnly })
  const existing = (plan.data ?? []).filter(
    item => slotId(item) === slotId(slot) && item.id !== entry?.id
  )
  const choices = (recipes.data ?? []).filter(item =>
    item.name?.toLowerCase().includes(search.toLowerCase())
  )

  function close() {
    clearForm()
    onClose()
  }

  async function save() {
    if (saving || removing || confirmingRemoval) return
    if (!date || (!selected && !noteOnly) || (noteOnly && !title.trim())) return
    setSaving(true)
    setError(null)
    const body = {
      ...slot,
      entryType: type,
      recipeId: noteOnly ? null : selected,
      title,
      text,
    }
    try {
      const result = entry
        ? await updateOneApiHouseholdsMealplansItemIdPut({
            path: { item_id: entry.id },
            body: {
              ...body,
              id: entry.id,
              groupId: entry.groupId,
              userId: entry.userId,
              recipeScale: entry.recipeScale,
            },
          })
        : await createOneApiHouseholdsMealplansPost({ body })
      if (result.error || !result.data) throw new Error("Save failed")
      await qc.invalidateQueries({ queryKey: ["mealplan"] })
      toastManager.add({
        title: entry ? "Meal plan updated" : "Added to meal plan",
        description: `${slotLabel(slot, today)} · ${type}`,
      })
      close()
    } catch {
      setError("Couldn't save this meal. Your choices are still here — please try again.")
    } finally {
      setSaving(false)
    }
  }

  async function remove() {
    if (!entry || saving || removing) return
    setRemoving(true)
    setError(null)
    try {
      const result = await deleteOneApiHouseholdsMealplansItemIdDelete({
        path: { item_id: entry.id },
      })
      if (result.error) throw new Error("Removal failed")
      await qc.invalidateQueries({ queryKey: ["mealplan"] })
      toastManager.add({ title: "Removed from meal plan", description: entryTitle(entry) })
      close()
    } catch {
      setError("Couldn't remove this meal. Please try again.")
    } finally {
      setRemoving(false)
    }
  }

  return (
    <Dialog.Root
      open
      onOpenChange={open => {
        if (!open && !saving && !removing) close()
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-black/60 backdrop-blur-xs" />
        <Dialog.Popup
          data-update-safe
          className="fixed top-1/2 left-1/2 z-50 mobile-dialog max-h-[90dvh] w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-gray-800 bg-gray-900 p-6 text-gray-100 shadow-xl"
        >
          <Dialog.Title className="font-serif text-2xl font-bold">
            {confirmingRemoval
              ? "Remove planned meal?"
              : entry
                ? "Edit planned meal"
                : "Add to meal plan"}
          </Dialog.Title>
          <Dialog.Description className="mt-2 text-sm text-gray-400">
            {confirmingRemoval && entry
              ? `${entryTitle(entry)} · ${slotLabel({ date: entry.date, endDate: entry.endDate ?? null }, today)} · ${entry.entryType ?? "dinner"}`
              : (recipe?.name ??
                (entry ? entryTitle(entry) : "Choose a recipe or leave a note for the day."))}
          </Dialog.Description>
          {error && (
            <p role="alert" className="mt-4 text-sm text-red-400">
              {error}
            </p>
          )}
          {confirmingRemoval ? (
            <div className="mt-5 space-y-4">
              <p className="text-sm text-gray-400">
                This removes the meal from your plan. The recipe will still be available.
              </p>
              <div className="flex flex-wrap justify-end gap-3">
                <button
                  type="button"
                  ref={focusKeepMealButton}
                  disabled={removing}
                  onClick={() => {
                    setConfirmingRemoval(false)
                    setError(null)
                  }}
                  className="min-h-11 rounded-full px-4 py-2 text-gray-300 disabled:opacity-50"
                >
                  Keep meal
                </button>
                <button
                  type="button"
                  disabled={removing}
                  onClick={() => void remove()}
                  className="min-h-11 rounded-full bg-red-600 px-5 py-2 font-medium text-white hover:bg-red-500 disabled:opacity-50"
                >
                  {removing ? "Removing…" : "Confirm removal"}
                </button>
              </div>
            </div>
          ) : (
            <form
              onSubmit={e => {
                e.preventDefault()
                void save()
              }}
              className="mt-5 space-y-4"
            >
              <fieldset className="space-y-3">
                <legend className="mb-2 text-sm font-semibold text-gray-300">Day</legend>
                <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
                  {quickDays.map(day => {
                    const forecast = weather.snapshot?.days.find(
                      forecast => forecast.date === day.date
                    )
                    const count =
                      weekPlan.data?.filter(item => item.date === day.date && !item.endDate)
                        .length ?? 0
                    const descriptionId = `plan-day-${day.date}`
                    return (
                      <div key={day.date} className="flex min-w-0 flex-col gap-2">
                        <button
                          type="button"
                          aria-label={day.fullLabel}
                          aria-describedby={descriptionId}
                          aria-pressed={!week && date === day.date}
                          onClick={() =>
                            updateForm({ date: day.date, week: false, customDate: false })
                          }
                          className={`flex min-h-16 flex-1 flex-col items-center rounded-lg border px-1 py-2 text-center transition-colors ${!week && date === day.date ? "border-orange-500 bg-orange-950 text-orange-200" : "border-gray-700 bg-gray-800 text-gray-300 hover:border-gray-500"}`}
                        >
                          <span className="block text-xs font-semibold">{day.label}</span>
                          <span className="mt-1 block text-xs">{day.detail}</span>
                          <span id={descriptionId} className="sr-only">
                            {[
                              forecast
                                ? `${weatherCondition(forecast.code)} · High ${Math.round(forecast.high)}°`
                                : "",
                              count > 0 ? `${count} ${count === 1 ? "meal" : "meals"} planned` : "",
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                          <span
                            aria-hidden="true"
                            className="mt-2 flex flex-col items-center gap-1 text-xs"
                          >
                            {count > 0 && (
                              <span className="inline-flex items-center gap-1">
                                <Icon path={mdiSilverwareForkKnife} size={0.55} aria-hidden />
                                <span aria-hidden>{count}</span>
                                <span className="sr-only">
                                  {count} {count === 1 ? "meal" : "meals"} planned
                                </span>
                              </span>
                            )}
                          </span>
                        </button>
                        <span
                          aria-hidden="true"
                          className="flex min-h-5 items-center justify-center gap-1 text-xs text-gray-400 [&>svg]:size-4"
                        >
                          {forecast && (
                            <>
                              <WeatherConditionIcon code={forecast.code} />
                              <span>{Math.round(forecast.high)}°</span>
                            </>
                          )}
                        </span>
                      </div>
                    )
                  })}
                </div>
                {weekStarts.size > 0 && (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {[...weekStarts].sort().map(start => {
                      const chosen = week && date === start
                      return (
                        <button
                          key={start}
                          type="button"
                          aria-pressed={chosen}
                          onClick={() => updateForm({ date: start, week: true, customDate: false })}
                          className={`min-h-11 rounded-lg border px-3 py-2 text-sm transition-colors ${chosen ? "border-orange-500 bg-orange-950 text-orange-200" : "border-gray-700 bg-gray-800 text-gray-300 hover:border-gray-500"}`}
                        >
                          {slotLabel(weekSlot(start), today)}
                        </button>
                      )
                    })}
                  </div>
                )}
                <p
                  aria-live="polite"
                  aria-label="Selected day weather"
                  className="text-xs text-gray-400"
                >
                  {week ? (
                    `Any day, ${slotDates(slot)}.`
                  ) : selectedForecast ? (
                    <>
                      {weatherCondition(selectedForecast.code)} · High{" "}
                      {Math.round(selectedForecast.high)}°C · {weatherLocation.name}
                      {weather.isStale ? " · Saved forecast" : ""}
                    </>
                  ) : weather.isPending ? (
                    "Loading weather…"
                  ) : (
                    "Forecast unavailable for this date."
                  )}
                </p>
                {weekPlan.isPending && (
                  <p role="status" className="text-xs text-gray-400">
                    Checking planned meals…
                  </p>
                )}
                {weekPlan.isError && (
                  <p className="text-xs text-gray-400">
                    Couldn't check planned meals for the week.{" "}
                    <button
                      type="button"
                      onClick={() => weekPlan.refetch()}
                      className="min-h-11 underline"
                    >
                      Retry
                    </button>
                  </p>
                )}
                <button
                  type="button"
                  aria-expanded={customDate}
                  onClick={() => updateForm({ customDate: !customDate })}
                  className="min-h-11 text-sm text-orange-400 underline underline-offset-4"
                >
                  Another date
                </button>
                {customDate && (
                  <label className="block space-y-2">
                    Choose date
                    <input
                      aria-label="Day"
                      type="date"
                      required={!week}
                      value={week ? "" : date}
                      onChange={e => updateForm({ date: e.target.value, week: false })}
                      className={fieldClass}
                    />
                  </label>
                )}
              </fieldset>
              <fieldset className="space-y-3">
                <legend className="mb-2 text-sm font-semibold text-gray-300">Meal</legend>
                <div className="flex gap-2">
                  {(["lunch", "dinner"] as const).map(meal => (
                    <button
                      key={meal}
                      type="button"
                      aria-pressed={type === meal}
                      onClick={() => updateForm({ type: meal, otherMeal: false })}
                      className={`min-h-11 flex-1 rounded-full border px-4 py-2 text-sm font-medium ${type === meal ? "border-orange-500 bg-orange-950 text-orange-200" : "border-gray-700 bg-gray-800 text-gray-300 hover:border-gray-500"}`}
                    >
                      {meal === "lunch" ? "Lunch" : "Dinner"}
                    </button>
                  ))}
                  <button
                    type="button"
                    aria-expanded={otherMeal}
                    onClick={() => updateForm({ otherMeal: !otherMeal })}
                    className={`min-h-11 rounded-full border px-4 py-2 text-sm ${!["lunch", "dinner"].includes(type) ? "border-orange-500 bg-orange-950 text-orange-200" : "border-gray-700 text-gray-300"}`}
                  >
                    {!["lunch", "dinner"].includes(type)
                      ? type.charAt(0).toUpperCase() + type.slice(1)
                      : "Other"}
                  </button>
                </div>
                {otherMeal && (
                  <label className="block space-y-2">
                    Other meal type
                    <select
                      value={["lunch", "dinner"].includes(type) ? "" : type}
                      onChange={e => {
                        if (e.target.value) updateForm({ type: e.target.value as PlanEntryType })
                      }}
                      className={fieldClass}
                    >
                      <option value="" disabled>
                        Choose a meal type
                      </option>
                      {mealTypes
                        .filter(meal => !["lunch", "dinner"].includes(meal))
                        .map(meal => (
                          <option key={meal} value={meal}>
                            {meal.charAt(0).toUpperCase() + meal.slice(1)}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
              </fieldset>
              {!recipe && !entry && (
                <label className="flex min-h-11 items-center gap-3">
                  <input
                    type="checkbox"
                    checked={noteOnly}
                    onChange={e => updateForm({ noteOnly: e.target.checked })}
                  />
                  Note only, such as eating out or leftovers
                </label>
              )}
              {noteOnly ? (
                <label className="block space-y-2">
                  Title
                  <input
                    required
                    value={title}
                    onChange={e => updateForm({ title: e.target.value })}
                    className={fieldClass}
                  />
                </label>
              ) : !recipe && !entry ? (
                <div>
                  <label className="block space-y-2">
                    Find a recipe
                    <input
                      type="search"
                      value={search}
                      onChange={e => updateForm({ search: e.target.value })}
                      className={fieldClass}
                    />
                  </label>
                  {recipes.isPending ? (
                    <p role="status">Loading recipes…</p>
                  ) : recipes.isError ? (
                    <p role="alert">
                      Couldn't load recipes.{" "}
                      <button type="button" onClick={() => recipes.refetch()}>
                        Try again
                      </button>
                    </p>
                  ) : (
                    <div className="mt-3 max-h-60 space-y-2 overflow-y-auto" aria-label="Recipes">
                      {choices.length === 0 && <p>No recipes match your search.</p>}
                      {choices.map(item => (
                        <label
                          key={item.id}
                          className={`flex cursor-pointer items-center gap-3 rounded-lg p-2 ${selected === item.id ? "bg-orange-950" : "bg-gray-800"}`}
                        >
                          <input
                            type="radio"
                            name="recipe"
                            value={item.id ?? ""}
                            checked={selected === item.id}
                            onChange={() => updateForm({ selected: item.id ?? "" })}
                          />
                          {recipeImageUrl(item.id, "min-original", item.image) && (
                            <img
                              src={recipeImageUrl(item.id, "min-original", item.image)!}
                              alt=""
                              className="size-14 rounded-sm object-cover"
                              loading="lazy"
                            />
                          )}
                          <span>{item.name}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              ) : null}
              <label className="block space-y-2">
                Planning note <span className="text-gray-400">(optional)</span>
                <textarea
                  value={text}
                  onChange={e => updateForm({ text: e.target.value })}
                  placeholder="Late finish, use the greens first…"
                  rows={2}
                  className={fieldClass}
                />
              </label>
              <section className="border-t border-gray-800 pt-3" aria-label="Already planned">
                <h3 className="text-sm font-semibold text-gray-300">
                  Already planned for this {week ? "week" : "day"}
                </h3>
                {plan.isPending ? (
                  <p role="status" className="text-sm text-gray-400">
                    Loading plan…
                  </p>
                ) : plan.isError ? (
                  <p className="text-sm text-gray-400">
                    Couldn't check this day.{" "}
                    <button type="button" onClick={() => plan.refetch()} className="underline">
                      Try again
                    </button>
                  </p>
                ) : existing.length ? (
                  <ul className="mt-2 space-y-1 text-sm text-gray-400">
                    {existing.map(item => (
                      <li key={item.id}>
                        <span className="capitalize">{item.entryType}</span> · {entryTitle(item)}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-gray-400">No other meals planned.</p>
                )}
                <p className="mt-2 text-xs text-gray-400">
                  {week
                    ? "Meals planned for a particular day aren't listed here."
                    : "Other meals on this day will stay in place."}
                </p>
              </section>
              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  disabled={saving}
                  onClick={close}
                  className="min-h-11 rounded-full px-4 py-2 text-gray-300"
                >
                  Cancel
                </button>
                <button
                  disabled={saving || !date || (noteOnly ? !title.trim() : !selected)}
                  className="min-h-11 rounded-full bg-orange-600 px-5 py-2 font-medium text-white hover:bg-orange-500 disabled:opacity-50"
                >
                  {saving ? "Saving…" : entry ? "Save changes" : "Add meal"}
                </button>
              </div>
              {entry && (
                <div className="border-t border-gray-800 pt-3">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => {
                      setError(null)
                      setConfirmingRemoval(true)
                    }}
                    className="min-h-11 rounded-full px-4 py-2 text-sm text-red-400 hover:bg-gray-800 disabled:opacity-50"
                  >
                    Remove from plan
                  </button>
                </div>
              )}
            </form>
          )}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
