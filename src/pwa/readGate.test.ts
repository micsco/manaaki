import { afterEach, beforeEach, expect, it, vi } from "vitest"

import {
  closeReadGate,
  READS_TIMEOUT_MS,
  resetReadGateForTesting,
  throughReadGate,
} from "./readGate"

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  resetReadGateForTesting()
  vi.useRealTimers()
})

it("lets a running read finish and starts no more once closed", async () => {
  let respond = (_value: string) => {}
  const running = throughReadGate(() => new Promise<string>(resolve => (respond = resolve)))
  const closed = vi.fn()
  void closeReadGate().then(closed)

  const late = vi.fn(async () => "late")
  void throughReadGate(late)
  await vi.advanceTimersByTimeAsync(100)
  expect(late).not.toHaveBeenCalled()
  expect(closed).not.toHaveBeenCalled()

  respond("plan")
  await expect(running).resolves.toBe("plan")
  await vi.advanceTimersByTimeAsync(20)
  expect(closed).toHaveBeenCalled()
})

it("stops counting a read that failed", async () => {
  await expect(throughReadGate(() => Promise.reject(new Error("offline")))).rejects.toThrow()
  const closed = vi.fn()
  void closeReadGate().then(closed)
  await vi.advanceTimersByTimeAsync(0)
  expect(closed).toHaveBeenCalled()
})

it("doesn't let a slow read hold the update for long", async () => {
  void throughReadGate(() => new Promise(() => {}))
  const closed = vi.fn()
  void closeReadGate().then(closed)
  await vi.advanceTimersByTimeAsync(READS_TIMEOUT_MS + 20)
  expect(closed).toHaveBeenCalled()
})
