import { createFileRoute } from "@tanstack/react-router"

import { handleOAuthStart } from "../server/nativeOidc"

export const Route = createFileRoute("/api/auth/oauth")({
  server: { handlers: { GET: ({ request }) => handleOAuthStart(request) } },
})
