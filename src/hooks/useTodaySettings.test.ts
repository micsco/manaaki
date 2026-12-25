import { act, renderHook } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { useTodaySettings } from "./useTodaySettings"

describe("useTodaySettings", () => {
  it("merges changes for a meal and keeps the other meals", () => {
    const { result } = renderHook(() => useTodaySettings("2026-12-25"))
    act(() => result.current.updateMeal("dinner", { eatAt: "15:00" }))
    act(() => result.current.updateMeal("lunch", { eatAt: "12:00" }))
    act(() => result.current.updateMeal("dinner", { headStarts: { 7: 30 } }))
    expect(result.current.meals).toEqual({
      dinner: { eatAt: "15:00", headStarts: { 7: 30 } },
      lunch: { eatAt: "12:00" },
    })
  })

  it("restores today's choices after a reload and forgets them the next day", () => {
    const first = renderHook(() => useTodaySettings("2026-12-25"))
    act(() => first.result.current.updateMeal("dinner", { eatAt: "15:00" }))
    first.unmount()
    expect(
      renderHook(() => useTodaySettings("2026-12-25")).result.current.meals.dinner?.eatAt
    ).toBe("15:00")
    const tomorrow = renderHook(() => useTodaySettings("2026-12-26"))
    expect(tomorrow.result.current.meals).toEqual({})
    act(() => tomorrow.result.current.updateMeal("lunch", { eatAt: "13:00" }))
    expect(tomorrow.result.current.meals).toEqual({ lunch: { eatAt: "13:00" } })
  })
})
