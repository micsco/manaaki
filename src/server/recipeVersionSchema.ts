import { z } from "zod"

import type { RecipeVersionDraft } from "../utils/recipeVersionDraft"

export const draftSchema = z.object({
  name: z
    .string()
    .min(1)
    .max(200)
    .describe(
      "Plain dish title with the new appliance in brackets, e.g. 'Lamb Tagine (Oven)'; no stray quotes or JSON."
    ),
  description: z
    .string()
    .max(2000)
    .describe("Short recipe summary tailored to the target appliance."),
  prepMinutes: z.number().int().min(0).max(1440).describe("Hands-on preparation time in minutes."),
  cookMinutes: z.number().int().min(0).max(1440).describe("Active cooking time in minutes."),
  totalMinutes: z
    .number()
    .int()
    .min(0)
    .max(4320)
    .describe("Total time including prep, cooking and any waiting time, in minutes."),
  waitingNote: z
    .string()
    .max(200)
    .nullable()
    .describe("Brief note explaining marinating, chilling or resting time, or null if none."),
  steps: z
    .array(z.string().min(1).max(2000))
    .min(1)
    .max(40)
    .describe("Ordered cooking method steps written directly for the target appliance."),
  notes: z
    .array(
      z.object({
        title: z.string().max(120).describe("Short heading for the note."),
        text: z.string().min(1).max(3000).describe("Helpful appliance-specific tip or note."),
      })
    )
    .max(10)
    .describe("New notes specific to the target appliance."),
  ingredientChanges: z
    .array(
      z.object({
        index: z.number().int().min(0).describe("0-based index into the original ingredient list."),
        quantity: z
          .number()
          .positive()
          .nullable()
          .describe("Replacement quantity, or null when removing or leaving unchanged."),
        remove: z.boolean().describe("True if the ingredient should be removed for this version."),
        reason: z
          .string()
          .min(1)
          .max(1000)
          .describe("Short explanation of why the ingredient changed."),
      })
    )
    .max(40)
    .describe("Only ingredients that change quantity or are removed from the original recipe."),
  newIngredients: z
    .array(
      z.object({
        text: z.string().min(1).max(300).describe("Full ingredient line including quantity."),
        reason: z.string().min(1).max(1000).describe("Short explanation of why it was added."),
      })
    )
    .max(10)
    .describe("Ingredients added for the target appliance version."),
  assumptions: z
    .array(z.string().min(1).max(1000))
    .max(10)
    .describe("Brief assumptions made during conversion."),
  confidence: z
    .enum(["high", "medium", "low"])
    .describe("Confidence in how reliably the recipe converts to the target appliance."),
}) satisfies z.ZodType<RecipeVersionDraft>
