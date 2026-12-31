import { describe, expect, it } from "vitest"

import type { PlanEntryOut } from "../api/generated/types.gen"
import { type DeepPartial, fixture } from "../test/fixture"
import { applyOrder, changedSlots, moveEntry, planLists, slotFromId } from "./planOrder"
import { daySlot, weekSlot } from "./planWeeks"

const monday = "2026-12-28"
const tuesday = "2026-12-29"
const entry = (value: DeepPartial<PlanEntryOut>) => fixture<PlanEntryOut>(value)
const lists = { "week:2026-12-28": [9], "day:2026-12-28": [1, 2, 3], "day:2026-12-29": [] }

describe("planLists", () => {
  it("orders by saved position and keeps week meals apart from the day they start on", () => {
    expect(
      planLists(
        [weekSlot(monday), daySlot(monday), daySlot(tuesday)],
        [
          entry({ id: 1, date: monday, position: 1, entryType: "breakfast" }),
          entry({ id: 2, date: monday, position: 0, entryType: "dinner" }),
          entry({ id: 9, date: monday, endDate: "2027-01-03", position: 0 }),
        ]
      )
    ).toEqual({ "week:2026-12-28": [9], "day:2026-12-28": [2, 1], "day:2026-12-29": [] })
  })

  it("falls back to meal order for plans cached before positions existed", () => {
    expect(
      planLists(
        [daySlot(monday)],
        [
          entry({ id: 1, date: monday, entryType: "dinner" }),
          entry({ id: 2, date: monday, entryType: "breakfast" }),
        ]
      )
    ).toEqual({ "day:2026-12-28": [2, 1] })
  })
})

describe("moveEntry", () => {
  it("moves within a day in both directions", () => {
    expect(moveEntry(lists, 1, 3)["day:2026-12-28"]).toEqual([2, 3, 1])
    expect(moveEntry(lists, 3, 1)["day:2026-12-28"]).toEqual([3, 1, 2])
  })

  it("moves onto a meal in another list, or into an empty day", () => {
    expect(moveEntry(lists, 9, 2)).toMatchObject({
      "week:2026-12-28": [],
      "day:2026-12-28": [1, 9, 2, 3],
    })
    expect(moveEntry(lists, 2, "day:2026-12-29")).toMatchObject({
      "day:2026-12-28": [1, 3],
      "day:2026-12-29": [2],
    })
  })

  it("changes nothing when dropped on itself, its own list or an unknown target", () => {
    for (const over of [2, "day:2026-12-28", "day:2030-01-01", 404])
      expect(moveEntry(lists, 2, over)).toBe(lists)
  })
})

describe("saving a move", () => {
  const moved = moveEntry(lists, 9, "day:2026-12-29")

  it("sends the complete order of only the lists that changed", () => {
    expect(changedSlots(lists, moved)).toEqual([
      { date: monday, endDate: "2027-01-03", entryIds: [] },
      { date: tuesday, endDate: null, entryIds: [9] },
    ])
    expect(changedSlots(lists, lists)).toEqual([])
  })

  it("gives moved entries their new day and position, leaving others alone", () => {
    const other = entry({ id: 1, date: monday, endDate: null, position: 4 })
    const week = entry({ id: 9, date: monday, endDate: "2027-01-03", position: 0 })
    expect(applyOrder([other, week], changedSlots(lists, moved))).toEqual([
      other,
      { id: 9, date: tuesday, endDate: null, position: 0 },
    ])
  })

  it("reads a list's dates back from its id", () => {
    expect(slotFromId("week:2026-12-28")).toEqual(weekSlot(monday))
    expect(slotFromId("day:2026-12-28")).toEqual(daySlot(monday))
  })
})
