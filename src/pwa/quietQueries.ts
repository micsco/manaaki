import { focusManager, type QueryClient } from "@tanstack/react-query"

export const QUIET_TIMEOUT_MS = 1000
const CHECK_MS = 20

export async function quietQueries(client: Pick<QueryClient, "isFetching">) {
  focusManager.setFocused(false)
  const giveUpAt = performance.now() + QUIET_TIMEOUT_MS
  while (client.isFetching() > 0 && performance.now() < giveUpAt)
    await new Promise<void>(resolve => window.setTimeout(resolve, CHECK_MS))
}
