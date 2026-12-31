import { mdiCalendarArrowRight, mdiChefHat } from "@mdi/js"
import { Link } from "@tanstack/react-router"
import type { ReactNode } from "react"

import type { PlanEntryOut } from "../api/generated/types.gen"
import { encodeRecipeId, recipeImageUrl, recipeUrl } from "../utils/recipe"
import { Icon } from "./Icon"
import { entryTitle } from "./MealPlanEntryCard"
import { RecipeCardTimeBadge, RecipeCardToolBadges } from "./RecipeCardMeta"

export function MealStory({
  entry,
  onEdit,
  timing,
  handle,
}: {
  entry: PlanEntryOut
  onEdit: () => void
  timing?: ReactNode
  handle?: ReactNode
}) {
  const title = entryTitle(entry)
  const src = recipeImageUrl(entry.recipe?.id, "min-original", entry.recipe?.image)
  const content = (
    <>
      {src && (
        <img
          src={src}
          alt=""
          loading="lazy"
          width={144}
          height={108}
          className="row-span-2 aspect-4/3 w-full rounded-lg object-cover transition-opacity group-hover:opacity-90"
        />
      )}
      <div className="min-w-0 self-start">
        {!timing && (
          <p className="mb-1 text-xs font-semibold tracking-widest text-gray-400 uppercase">
            {entry.entryType ?? "dinner"}
          </p>
        )}
        <h3 className="font-serif text-xl leading-snug font-bold text-gray-100 group-hover:text-orange-200 group-focus-visible:underline group-focus-visible:decoration-orange-400 group-focus-visible:underline-offset-4">
          {title}
        </h3>
        {entry.text && entry.text !== title && (
          <p className="mt-1 text-sm leading-relaxed text-gray-400">{entry.text}</p>
        )}
      </div>
    </>
  )
  const classes = `grid content-start items-start gap-x-4 ${src ? "grid-cols-[96px_minmax(0,1fr)_44px] sm:grid-cols-[128px_minmax(0,1fr)_44px]" : "grid-cols-[minmax(0,1fr)_auto]"}`
  return (
    <article className={`group/meal ${classes}`}>
      {entry.recipe?.id && entry.recipe.slug ? (
        <Link to={recipeUrl(entry.recipe.id, entry.recipe.slug)} className="group contents">
          {content}
        </Link>
      ) : (
        <div className="group contents">{content}</div>
      )}
      <div className={`mt-2 min-w-0 ${src ? "col-start-2" : ""}`}>
        {timing}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {entry.recipe && (
            <>
              {!timing && <RecipeCardTimeBadge recipe={entry.recipe} />}
              <RecipeCardToolBadges recipe={entry.recipe} />
              {entry.recipe.id && entry.recipe.slug && (
                <Link
                  to="/recipes/$id/$slug"
                  params={{ id: encodeRecipeId(entry.recipe.id), slug: entry.recipe.slug }}
                  search={{ cook: true }}
                  aria-label={`Cook ${title}`}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-orange-400 hover:bg-gray-800 hover:text-orange-300 focus-visible:outline-2 focus-visible:outline-orange-400"
                >
                  <Icon path={mdiChefHat} size={0.7} aria-hidden />
                  Cook
                </Link>
              )}
            </>
          )}
        </div>
      </div>
      <div
        className={`row-span-2 row-start-1 flex ${src ? "col-start-3 flex-col" : "col-start-2"}`}
      >
        <button
          type="button"
          onClick={onEdit}
          aria-label={`Adjust plan for ${title}`}
          title="Adjust plan: change date, meal type or note"
          className="inline-flex size-11 items-center justify-center rounded-full text-gray-400 transition-[color,background-color,opacity] hover:bg-gray-800 hover:text-white focus-visible:bg-gray-800 focus-visible:outline-2 focus-visible:outline-orange-400 motion-reduce:transition-none [@media(hover:hover)_and_(pointer:fine)]:opacity-0 [@media(hover:hover)_and_(pointer:fine)]:group-focus-within/meal:opacity-100 [@media(hover:hover)_and_(pointer:fine)]:group-hover/meal:opacity-100"
        >
          <Icon path={mdiCalendarArrowRight} size={0.75} aria-hidden={true} />
        </button>
        {handle}
      </div>
    </article>
  )
}
