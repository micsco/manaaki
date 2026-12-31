# Meal plan

`/plan` shows seven days from the chosen date, with meals that have no fixed day
in a section of their own at the top.

## Meals for any day of a week

Choosing **Sometime this week** or **Sometime next week** in the meal dialog saves
an entry whose `date` is the first day of that week and whose `endDate` is six days
later, which is how Mealie stores them. The first day comes from the household's
preferences, so both apps agree on the week. If the preferences can't be loaded,
the dialog only offers days, and existing week meals still appear.

A week meal's `date` is not a day it is planned for. Anything that filters entries
by day must also check that `endDate` is empty.

- **Today** leaves week meals out.
- **Build shopping list** includes the meals of every week that overlaps the chosen
  days. Untick any that aren't needed.
- **Recent meals** shows a week meal once its week has ended.

## Order

Meals follow Mealie's saved `position`. Drag a meal by its handle to change the
order, move it to another day, or give a week meal a day. The handle also works
from the keyboard: space picks up, the arrow keys move, space drops, escape cancels.

`PUT /api/households/mealplans/reorder` takes the complete list of entries for each
day or week that changed. Mealie answers 409 when that list is out of date, such as
after a change on another device. The meal then goes back and the plan reloads.

The list logic is in `src/utils/planOrder.ts` and the week dates are in
`src/utils/planWeeks.ts`.
