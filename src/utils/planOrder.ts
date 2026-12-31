import type { PlanEntryOut, PlanEntryReorderUpdate } from "../api/generated/types.gen"
import { mealTypes } from "./mealTypes"
import { daySlot, type PlanSlot, weekSlot } from "./planWeeks"

export type PlanLists = Record<string, number[]>

export function slotId({ date, endDate }: { date: string; endDate?: string | null }): string {
  return `${endDate ? "week" : "day"}:${date}`
}

export function slotFromId(id: string): PlanSlot {
  const [kind, date] = id.split(":")
  return kind === "week" ? weekSlot(date) : daySlot(date)
}

function byPlanOrder(a: PlanEntryOut, b: PlanEntryOut): number {
  return (
    (a.position ?? 0) - (b.position ?? 0) ||
    mealTypes.indexOf(a.entryType ?? "dinner") - mealTypes.indexOf(b.entryType ?? "dinner")
  )
}

export function planLists(slots: PlanSlot[], entries: PlanEntryOut[]): PlanLists {
  return Object.fromEntries(
    slots.map(slot => {
      const id = slotId(slot)
      return [
        id,
        entries
          .filter(entry => slotId(entry) === id)
          .sort(byPlanOrder)
          .map(entry => entry.id),
      ]
    })
  )
}

export function slotHolding(lists: PlanLists, id: number | string): string | undefined {
  if (typeof id === "string") return id in lists ? id : undefined
  return Object.keys(lists).find(slot => lists[slot].includes(id))
}

export function moveEntry(lists: PlanLists, entryId: number, overId: number | string): PlanLists {
  const from = slotHolding(lists, entryId)
  const to = slotHolding(lists, overId)
  if (!from || !to || entryId === overId) return lists
  if (from === to && typeof overId === "string") return lists
  const target = typeof overId === "string" ? lists[to].length : lists[to].indexOf(overId)
  const remaining = lists[from].filter(id => id !== entryId)
  const destination = [...(from === to ? remaining : lists[to])]
  destination.splice(target, 0, entryId)
  return { ...lists, [from]: remaining, [to]: destination }
}

export function changedSlots(before: PlanLists, after: PlanLists): PlanEntryReorderUpdate[] {
  return Object.keys(after)
    .filter(slot => after[slot].join() !== (before[slot] ?? []).join())
    .map(slot => ({ ...slotFromId(slot), entryIds: after[slot] }))
}

export function applyOrder(
  entries: PlanEntryOut[],
  changes: PlanEntryReorderUpdate[]
): PlanEntryOut[] {
  const placed = new Map(
    changes.flatMap(({ date, endDate, entryIds }) =>
      entryIds.map((id, position) => [id, { date, endDate: endDate ?? null, position }] as const)
    )
  )
  return entries.map(entry => ({ ...entry, ...placed.get(entry.id) }))
}
