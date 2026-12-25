# Today

`/today` is the signed-in home page. It turns everything planned for today into
meals, and works out when to start each dish so that they are ready together.
Signed-out visitors go to `/recipes` as before, and `/today` asks them to sign in.

## Meals

Plan entries are grouped by meal type. Sides, drinks and desserts are served with
the main meal of the day (dinner, otherwise lunch, otherwise breakfast). Snacks
stay separate.

Each meal has an **Eat at** time, which starts at 08:00 for breakfast, 12:30 for
lunch, 15:30 for a snack and 19:00 for anything else. The chosen time and any
earlier starts are kept on that device for that day only (`today` in the cooking
storage, cleared on sign-out). Mealie has no field for a meal time, so other
devices don't see them.

## Start times

A dish starts its total time before the meal, using the times stored on the
recipe. The part spent cooking is estimated from the cook time: resting, cooling
or standing at the end of `extras.waitingTime` comes after the cooking, and any
other waiting, such as marinating, comes before it. Dishes without usable times
are listed last. Once a start has passed, the dish shows when it would be ready
if it were started now.

## Sharing an appliance

Two dishes that need the same appliance at the same time show a warning, with a
button that starts the earlier one sooner when up to 90 minutes would fix it:

- **Oven:** only when the temperatures differ by more than 10°C.
  `src/utils/ovenTemperature.ts` reads them from the method. It uses the
  conventional setting, adds 20°C to a fan-only one, converts Fahrenheit, and
  ignores food temperatures, air fryer steps and Dutch ovens.
- **Air fryer and slow cooker:** any overlap, for recipes with that tool. An
  appliance's `sharing` text in `src/utils/householdAppliances.ts` says how to fit
  two dishes in at once.

The times are estimates, so the warning says "about". A recipe that uses the oven
without giving a temperature isn't checked.

## Switching to another version

A dish whose recipe has linked versions (see `docs/recipe-versions.md`) shows the
same Oven / Air fryer / Slow cooker choice as the recipe page. Choosing one points
the plan entry at that version, for everyone in the household, and keeps its date,
note and scale.

## Data

Today uses the same seven-day query as Plan, so the two stay in step and share the
offline copy. It also loads the full recipe for each of today's dishes, for the
method and waiting note.

PostHog gets `dish_start_moved_earlier` (`meal`, `minutes`) and
`planned_version_switched` (`to_method`).
