import { Dialog } from "@base-ui/react/dialog"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useRouter } from "@tanstack/react-router"
import { useEffect, useId, useMemo, useState } from "react"

import type { ParsedIngredient } from "../api/generated/types.gen"
import {
  createIngredientMatch,
  loadIngredientCatalog,
  type IngredientCatalog,
} from "../api/ingredientCatalog"
import { prefetchIngredientPopularity } from "../api/ingredientPopularityCache"
import {
  ingredientNeedsReview,
  ingredientReviewKey,
  parseRecipeIngredients,
  saveReviewedIngredients,
  unparsedIngredients,
  type IngredientReview,
  type RecipeIngredientsSource,
} from "../api/recipeParsing"
import { useCurrentUser } from "../hooks/useCurrentUser"
import { clearDraft, usePersistentDraft } from "../hooks/usePersistentDraft"
import { useHoldAppUpdate } from "../pwa/updateHolds"
import { useOnline } from "../pwa/useOnline"
import {
  alternativeLabel,
  describeAlternatives,
  formatQuantity,
  ingredientAlternatives,
} from "../utils/recipe"
import { IngredientSuggestions } from "./IngredientSuggestions"

type ReviewDraft = { review: IngredientReview }

function ingredientsFingerprint(recipe: RecipeIngredientsSource) {
  const text = JSON.stringify(recipe.recipeIngredient ?? [])
  let hash = 5381
  for (let index = 0; index < text.length; index++)
    hash = (Math.imul(hash, 33) + text.charCodeAt(index)) | 0
  return `${text.length}:${(hash >>> 0).toString(36)}`
}

export function IngredientParsingAction({ recipe }: { recipe: RecipeIngredientsSource }) {
  const current = useCurrentUser()
  const userId = current?.user?.id ?? ""
  const recipeId = recipe.id || recipe.slug || ""
  const queryClient = useQueryClient()
  const queryKey = ingredientReviewKey(userId, recipeId)
  const { data: prepared } = useQuery<IngredientReview>({ queryKey, enabled: false })
  const draftKey = `ingredient-review:${userId}:${recipeId}`
  const rowsDraftKey = `${draftKey}:rows`
  const draftBase = ingredientsFingerprint(recipe)
  const [draft, setDraft, clearReviewDraft] = usePersistentDraft<ReviewDraft | null>(
    draftKey,
    null,
    { base: draftBase }
  )
  const review = draft?.review ?? prepared
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState("")
  const online = useOnline()
  useHoldAppUpdate(pending, "parsing ingredients")
  const hasDraft = Boolean(draft)
  useEffect(() => {
    if (prepared && !hasDraft && userId && recipeId) setDraft({ review: prepared })
  }, [prepared, hasDraft, userId, recipeId, setDraft])
  const reviewFoodNames = review
    ? JSON.stringify(review.parsed.map(item => item.ingredient.food?.name ?? ""))
    : null
  useEffect(() => {
    if (reviewFoodNames && online && userId && !current?.isAnonymous)
      void prefetchIngredientPopularity(queryClient, userId, JSON.parse(reviewFoodNames))
  }, [reviewFoodNames, online, userId, current?.isAnonymous, queryClient])
  const count = unparsedIngredients(recipe).length
  if (!current || current.isAnonymous || !userId || !recipeId || !count) return null
  async function start() {
    setError("")
    if (review) {
      setOpen(true)
      return
    }
    setPending(true)
    try {
      const parsed = await parseRecipeIngredients(recipeId)
      queryClient.setQueryData(queryKey, parsed)
      clearDraft(rowsDraftKey)
      setDraft({ review: parsed })
      setOpen(true)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not parse ingredients.")
    } finally {
      setPending(false)
    }
  }
  return (
    <div className="mb-5 rounded-xl border border-orange-900/50 bg-orange-950/20 p-4">
      <p className="mb-3 text-sm text-gray-300">
        {review
          ? "Parsed suggestions are ready to review."
          : "Separate ingredient amounts, foods, and units for better serving sizes and shopping lists."}
      </p>
      <button
        disabled={!online || pending}
        onClick={() => void start()}
        className="min-h-11 rounded-xl bg-orange-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
      >
        {pending
          ? "Parsing ingredients…"
          : review
            ? "Review parsed ingredients"
            : "Parse ingredients with AI"}
      </button>
      {!online && (
        <p className="mt-2 text-sm text-gray-400">Reconnect to parse or save ingredients.</p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-300">
          {error}
        </p>
      )}
      {open && review && (
        <IngredientReviewDialog
          review={review}
          userId={userId}
          rowsDraftKey={rowsDraftKey}
          draftBase={draftBase}
          onClose={() => setOpen(false)}
          onSaved={() => {
            clearReviewDraft()
            setOpen(false)
          }}
        />
      )}
    </div>
  )
}

type ReviewRow = {
  id: string
  parsed: ParsedIngredient
  keepOriginal: boolean
}

type StoredReviewRow = ReviewRow & { blankQuantity?: true }

function initialReviewRows(review: IngredientReview): ReviewRow[] {
  return review.parsed.map((parsed, index) => ({
    id: `ingredient-${index}`,
    parsed: structuredClone(parsed),
    keepOriginal: false,
  }))
}

function storeReviewRows(rows: ReviewRow[]): StoredReviewRow[] {
  return rows.map(row =>
    Number.isNaN(row.parsed.ingredient.quantity) ? { ...row, blankQuantity: true } : row
  )
}

function restoreReviewRows(rows: StoredReviewRow[]): ReviewRow[] {
  return rows.map(({ blankQuantity, ...row }) =>
    blankQuantity
      ? {
          ...row,
          parsed: { ...row.parsed, ingredient: { ...row.parsed.ingredient, quantity: Number.NaN } },
        }
      : row
  )
}

function IngredientReviewDialog({
  review,
  userId,
  rowsDraftKey,
  draftBase,
  onClose,
  onSaved,
}: {
  review: IngredientReview
  userId: string
  rowsDraftKey: string
  draftBase: string
  onClose: () => void
  onSaved: () => void
}) {
  const [storedRows, setStoredRows, clearRows] = usePersistentDraft<StoredReviewRow[] | null>(
    rowsDraftKey,
    null,
    { base: draftBase }
  )
  const rows = useMemo(
    () => (storedRows ? restoreReviewRows(storedRows) : initialReviewRows(review)),
    [storedRows, review]
  )
  function setRows(update: (previous: ReviewRow[]) => ReviewRow[]) {
    setStoredRows(previous =>
      storeReviewRows(update(previous ? restoreReviewRows(previous) : initialReviewRows(review)))
    )
  }
  function close() {
    clearRows()
    onClose()
  }
  const [pending, setPending] = useState(false)
  const [error, setError] = useState("")
  const online = useOnline()
  const queryClient = useQueryClient()
  const router = useRouter()
  useHoldAppUpdate(pending, "saving ingredients")
  const catalogQuery = useQuery({
    queryKey: ["ingredientCatalog", userId],
    queryFn: loadIngredientCatalog,
    enabled: online,
  })
  const unmatched = rows.filter(
    row =>
      !row.keepOriginal &&
      ((row.parsed.ingredient.food && !row.parsed.ingredient.food.id) ||
        (row.parsed.ingredient.unit && !row.parsed.ingredient.unit.id))
  )
  const invalid = rows.some(
    row =>
      !row.keepOriginal &&
      row.parsed.ingredient.quantity != null &&
      (!Number.isFinite(row.parsed.ingredient.quantity) || row.parsed.ingredient.quantity < 0)
  )
  const needsReview = rows.some(row => !row.keepOriginal && ingredientNeedsReview(row.parsed))
  const unresolved = unmatched.length > 0 || invalid
  function change(index: number, row: ReviewRow) {
    setRows(previous =>
      previous.map((value, position) => {
        if (position === index) return row
        const ingredient = { ...value.parsed.ingredient }
        for (const kind of ["food", "unit"] as const) {
          const before = previous[index].parsed.ingredient[kind]
          const after = row.parsed.ingredient[kind]
          const other = ingredient[kind]
          if (
            !before?.id &&
            after?.id &&
            other &&
            !other.id &&
            other.name.trim().toLowerCase() === before?.name.trim().toLowerCase()
          ) {
            ingredient[kind] = after
          }
        }
        return { ...value, parsed: { ...value.parsed, ingredient } }
      })
    )
  }
  async function save() {
    if (pending || !online || unresolved) return
    setPending(true)
    setError("")
    try {
      await saveReviewedIngredients(
        review,
        rows.map(row => (row.keepOriginal ? null : row.parsed))
      )
      queryClient.removeQueries({
        queryKey: ingredientReviewKey(userId, review.recipe.id || review.recipe.slug || ""),
        exact: true,
      })
      clearRows()
      onSaved()
      await queryClient.invalidateQueries({ queryKey: ["recipes"] })
      await router.invalidate()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save ingredients.")
    } finally {
      setPending(false)
    }
  }
  return (
    <Dialog.Root
      open
      onOpenChange={value => {
        if (!value && !pending) close()
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/60" />
        <Dialog.Popup className="fixed top-1/2 left-1/2 z-[60] mobile-dialog max-h-[90dvh] w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto overscroll-contain rounded-2xl border border-gray-800 bg-gray-900 p-5 text-gray-200">
          <Dialog.Title className="text-xl font-semibold">Review parsed ingredients</Dialog.Title>
          <Dialog.Description className="my-3 text-sm text-gray-400">
            Scan the suggestions and edit anything that looks wrong. Save ingredients applies your
            changes together.
          </Dialog.Description>
          <p role="status" className="mb-3 text-sm text-gray-300">
            {rows.length} {rows.length === 1 ? "ingredient" : "ingredients"} ·{" "}
            {unmatched.length
              ? `${unmatched.length} ${unmatched.length === 1 ? "needs" : "need"} matching`
              : invalid
                ? "Check amounts"
                : needsReview
                  ? "Review suggestions"
                  : "Ready to save"}
          </p>
          {unmatched.length > 0 && (
            <button
              type="button"
              disabled={pending || !online}
              className="mb-3 min-h-11 text-sm text-orange-300 underline"
              onClick={() => {
                const unmatchedIds = new Set(unmatched.map(row => row.id))
                setRows(previous =>
                  previous.map(row =>
                    unmatchedIds.has(row.id) ? { ...row, keepOriginal: true } : row
                  )
                )
              }}
            >
              Keep originals for unmatched ingredients
            </button>
          )}
          {catalogQuery.error && (
            <div role="alert" className="mb-4 text-sm text-red-300">
              Could not load foods and units.{" "}
              <button onClick={() => void catalogQuery.refetch()} className="min-h-11 underline">
                Retry matching data
              </button>
            </div>
          )}
          <form
            onSubmit={event => {
              event.preventDefault()
              void save()
            }}
          >
            <fieldset disabled={pending} className="space-y-4">
              {rows.map((row, index) => (
                <IngredientReviewRow
                  key={row.id}
                  row={row}
                  userId={userId}
                  index={index}
                  catalog={catalogQuery.data}
                  disabled={!online}
                  onChange={value => change(index, value)}
                  onCreated={() =>
                    void queryClient.invalidateQueries({
                      queryKey: ["ingredientCatalog", userId],
                    })
                  }
                />
              ))}
            </fieldset>
            {unresolved && (
              <p role="status" className="my-3 text-sm text-orange-300">
                {invalid
                  ? "Enter valid, non-negative amounts before saving."
                  : "Choose a food or unit for unmatched ingredients, or keep their original text."}
              </p>
            )}
            {error && (
              <p role="alert" className="my-3 text-sm text-red-300">
                {error}
              </p>
            )}
            <div className="sticky bottom-0 mt-4 flex flex-wrap justify-end gap-3 bg-gray-900 py-3">
              <Dialog.Close
                disabled={pending}
                className="min-h-11 rounded-xl border border-gray-700 px-4"
              >
                Cancel
              </Dialog.Close>
              <button
                disabled={!online || pending || unresolved}
                className="min-h-11 rounded-xl bg-orange-600 px-4 disabled:opacity-50"
              >
                {pending ? "Saving…" : "Save ingredients"}
              </button>
            </div>
          </form>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function IngredientReviewRow({
  userId,
  row,
  index,
  catalog,
  disabled,
  onChange,
  onCreated,
}: {
  row: ReviewRow
  userId: string
  index: number
  catalog?: IngredientCatalog
  disabled: boolean
  onChange: (row: ReviewRow) => void
  onCreated: () => void
}) {
  const id = useId()
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState("")
  useHoldAppUpdate(creating, "creating ingredient match")
  const ingredient = row.parsed.ingredient
  const hasMissingMatch = Boolean(
    (ingredient.food && !ingredient.food.id) || (ingredient.unit && !ingredient.unit.id)
  )
  const [expanded, setExpanded] = useState(hasMissingMatch)
  const foodNames = useMemo(
    () => new Map((catalog?.food ?? []).flatMap(food => (food.id ? [[food.id, food.name]] : []))),
    [catalog]
  )
  const suggestion =
    [
      ingredient.quantity ? formatQuantity(ingredient.quantity) : "",
      ingredient.unit?.name,
      ingredient.food?.name,
      ingredient.note,
      describeAlternatives(ingredientAlternatives(ingredient, foodNames)).recipe,
    ]
      .filter(Boolean)
      .join(" ") || row.parsed.input

  async function create(kind: "food" | "unit") {
    const name = ingredient[kind]?.name
    if (!name || !catalog || disabled) return
    setCreating(true)
    setError("")
    try {
      const match = await createIngredientMatch(kind, name)
      onChange({
        ...row,
        parsed: { ...row.parsed, ingredient: { ...ingredient, [kind]: match } },
      })
      onCreated()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not create match.")
    } finally {
      setCreating(false)
    }
  }
  return (
    <fieldset
      className="space-y-3 rounded-xl border border-gray-700 p-4"
      disabled={disabled || creating}
    >
      <legend className="sr-only">Ingredient {index + 1}</legend>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1 break-words">
          <p className="text-sm text-gray-400">Original: {row.parsed.input}</p>
          <p className="text-base font-medium text-gray-100">
            {row.keepOriginal ? row.parsed.input : suggestion}
          </p>
          <p className="text-xs text-orange-300">
            {row.keepOriginal
              ? "Keeping original"
              : hasMissingMatch
                ? "Needs a food or unit match"
                : ingredientNeedsReview(row.parsed)
                  ? "Double-check this suggestion"
                  : "Matched"}
          </p>
        </div>
        <button
          type="button"
          aria-label={`Edit ingredient ${index + 1}`}
          aria-expanded={expanded}
          aria-controls={`${id}-fields`}
          onClick={() => setExpanded(value => !value)}
          className="min-h-11 shrink-0 px-2 text-sm text-orange-300 underline"
        >
          {expanded ? "Done" : "Edit"}
        </button>
      </div>
      <div id={`${id}-fields`} hidden={!expanded}>
        {expanded && (
          <div className="space-y-3">
            <button
              type="button"
              onClick={() => onChange({ ...row, keepOriginal: !row.keepOriginal })}
              className="min-h-11 text-sm text-orange-300 underline"
            >
              {row.keepOriginal ? "Use parsed suggestion" : "Keep original text"}
            </button>
            {!row.keepOriginal && (
              <>
                <label className="block text-sm">
                  Quantity
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    value={Number.isNaN(ingredient.quantity) ? "" : (ingredient.quantity ?? 0)}
                    onChange={event =>
                      onChange({
                        ...row,
                        parsed: {
                          ...row.parsed,
                          ingredient: { ...ingredient, quantity: event.target.valueAsNumber },
                        },
                      })
                    }
                    className="mt-1 min-h-11 w-full rounded-lg border border-gray-700 bg-gray-800 px-3 text-base"
                  />
                </label>
                {(["unit", "food"] as const).map(kind => (
                  <div key={kind}>
                    <IngredientSuggestions
                      id={`${id}-${kind}`}
                      label={kind === "food" ? "Food" : "Unit"}
                      items={catalog?.[kind] ?? []}
                      value={ingredient[kind]}
                      userId={userId}
                      disabled={disabled || creating}
                      popularityEnabled={kind === "food" && !disabled}
                      onChange={match =>
                        onChange({
                          ...row,
                          parsed: {
                            ...row.parsed,
                            ingredient: { ...ingredient, [kind]: match },
                          },
                        })
                      }
                    />
                    {ingredient[kind] && !ingredient[kind]?.id && (
                      <div className="mt-1 text-sm text-orange-300">
                        Unmatched {kind}. Choose an existing match or{" "}
                        <button
                          type="button"
                          disabled={!catalog || creating}
                          onClick={() => void create(kind)}
                          className="min-h-11 underline"
                        >
                          Create {kind} “{ingredient[kind]?.name}”
                        </button>
                        . New records are added to Mealie immediately.
                      </div>
                    )}
                  </div>
                ))}
                <label className="block text-sm">
                  Preparation / note
                  <input
                    value={ingredient.note ?? ""}
                    onChange={event =>
                      onChange({
                        ...row,
                        parsed: {
                          ...row.parsed,
                          ingredient: { ...ingredient, note: event.target.value },
                        },
                      })
                    }
                    className="mt-1 min-h-11 w-full rounded-lg border border-gray-700 bg-gray-800 px-3 text-base"
                  />
                </label>
                {(ingredient.substitutions ?? []).map((substitution, position) => {
                  const label = alternativeLabel(substitution, foodNames)
                  if (!label) return null
                  return (
                    <div
                      // eslint-disable-next-line react/no-array-index-key -- alternatives have no id and keep their order while editing
                      key={position}
                      className="flex items-center justify-between gap-3 text-sm text-gray-300"
                    >
                      <span>Alternative: {label}</span>
                      <button
                        type="button"
                        aria-label={`Remove alternative ${label}`}
                        onClick={() =>
                          onChange({
                            ...row,
                            parsed: {
                              ...row.parsed,
                              ingredient: {
                                ...ingredient,
                                substitutions: ingredient.substitutions?.filter(
                                  (_, index) => index !== position
                                ),
                              },
                            },
                          })
                        }
                        className="min-h-11 shrink-0 text-orange-300 underline"
                      >
                        Remove
                      </button>
                    </div>
                  )
                })}
              </>
            )}
          </div>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-300">
          {error}
        </p>
      )}
    </fieldset>
  )
}
