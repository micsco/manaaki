import { focusManager, QueryClient, QueryObserver } from "@tanstack/react-query"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { QUIET_TIMEOUT_MS, quietQueries } from "./quietQueries"

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  focusManager.setFocused(undefined)
})

it("stops background refreshes from starting", async () => {
  const client = new QueryClient()
  const queryFn = vi.fn(async () => "plan")
  const stop = new QueryObserver(client, {
    queryKey: ["mealplan"],
    queryFn,
    refetchInterval: 60_000,
  }).subscribe(() => {})
  await vi.advanceTimersByTimeAsync(60_000)
  expect(queryFn).toHaveBeenCalledTimes(2)
  await quietQueries(client)
  await vi.advanceTimersByTimeAsync(300_000)
  expect(queryFn).toHaveBeenCalledTimes(2)
  stop()
  client.clear()
})

it("waits for a running request to finish", async () => {
  const isFetching = vi.fn(() => 1)
  const done = vi.fn()
  void quietQueries({ isFetching }).then(done)
  await vi.advanceTimersByTimeAsync(100)
  expect(done).not.toHaveBeenCalled()
  isFetching.mockReturnValue(0)
  await vi.advanceTimersByTimeAsync(20)
  expect(done).toHaveBeenCalled()
})

it("doesn't let a slow request hold the update for long", async () => {
  const done = vi.fn()
  void quietQueries({ isFetching: () => 1 }).then(done)
  await vi.advanceTimersByTimeAsync(QUIET_TIMEOUT_MS + 20)
  expect(done).toHaveBeenCalled()
})
