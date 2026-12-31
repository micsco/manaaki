import type { RecipeOut } from "../api/generated/types.gen"
import { useCurrentUser } from "../hooks/useCurrentUser"
import { todayIsoDateString } from "../hooks/useMealPlan"
import { usePersistentDraft } from "../hooks/usePersistentDraft"
import { LazyMealPlanDialog } from "./LazyDialogs"

export function AddToMealPlanButton({
  recipe,
}: {
  recipe: Partial<Pick<RecipeOut, "id" | "name">>
}) {
  const user = useCurrentUser()
  const [open, setOpen, close] = usePersistentDraft(
    `meal-plan:open:recipe:${recipe.id ?? ""}`,
    false
  )
  if (!recipe.id || !user || user.isAnonymous) return null
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="min-h-11 rounded-full bg-gray-800 px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-gray-700"
      >
        Add to meal plan
      </button>
      {open && (
        <LazyMealPlanDialog
          date={todayIsoDateString()}
          recipe={{ id: recipe.id, name: recipe.name }}
          onClose={close}
        />
      )}
    </>
  )
}
