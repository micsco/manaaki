import { createFileRoute } from "@tanstack/react-router"

import { recipeVersionPreflightHandler } from "../server/recipeVersionPreflightHandler"

export const Route = createFileRoute("/api/manaaki/recipe-versions/preflight")({
  server: { handlers: { POST: ({ request }) => recipeVersionPreflightHandler(request) } },
})
