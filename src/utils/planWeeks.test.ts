import { describe, expect, it } from "vitest"

import { addDays, daySlot, slotLabel, weekContaining, weekSlot } from "./planWeeks"

describe("weekContaining", () => {
  it("starts the week on the household's first day, across a year boundary", () => {
    expect(weekContaining("2026-12-31", 1)).toEqual({ date: "2026-12-28", endDate: "2027-01-03" })
    expect(weekContaining("2026-12-31", 0)).toEqual({ date: "2026-12-27", endDate: "2027-01-02" })
    expect(weekContaining("2026-12-31", 6)).toEqual({ date: "2026-12-26", endDate: "2027-01-01" })
  })

  it("keeps the first and last days in the same week", () => {
    expect(weekContaining("2026-12-28", 1).date).toBe("2026-12-28")
    expect(weekContaining("2027-01-03", 1).date).toBe("2026-12-28")
  })

  it("counts calendar days when the clocks change", () => {
    expect(addDays("2026-03-28", 2)).toBe("2026-03-30")
    expect(addDays("2026-10-24", 6)).toBe("2026-10-30")
  })
})

describe("slotLabel", () => {
  const today = "2026-12-31"

  it("names this week and next week, and gives the dates of any other", () => {
    expect(slotLabel(weekSlot("2026-12-28"), today)).toBe("Sometime this week")
    expect(slotLabel(weekSlot("2027-01-04"), today)).toBe("Sometime next week")
    expect(slotLabel(weekSlot("2027-01-11"), today)).toBe("Sometime 11 Jan – 17 Jan")
  })

  it("names a day in full", () => {
    expect(slotLabel(daySlot("2026-12-31"), today)).toMatch(/^Thursday,? 31 December$/)
  })
})
