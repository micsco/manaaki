import { toIsoDateString } from "../hooks/useMealPlan"

export type PlanSlot = { date: string; endDate: string | null }

export function addDays(date: string, days: number): string {
  const result = new Date(`${date}T00:00:00`)
  result.setDate(result.getDate() + days)
  return toIsoDateString(result)
}

export function daySlot(date: string): PlanSlot {
  return { date, endDate: null }
}

export function weekSlot(start: string): PlanSlot {
  return { date: start, endDate: addDays(start, 6) }
}

export function weekContaining(date: string, firstDayOfWeek: number): PlanSlot {
  const daysIn = (new Date(`${date}T00:00:00`).getDay() - firstDayOfWeek + 7) % 7
  return weekSlot(addDays(date, -daysIn))
}

function formatDay(date: string, options: Intl.DateTimeFormatOptions): string {
  return new Date(`${date}T00:00:00`).toLocaleDateString("en-GB", options)
}

export function slotDates({ date, endDate }: PlanSlot): string {
  const short = { day: "numeric", month: "short" } as const
  return endDate
    ? `${formatDay(date, short)} – ${formatDay(endDate, short)}`
    : formatDay(date, short)
}

export function slotLabel(slot: PlanSlot, today: string): string {
  const { date, endDate } = slot
  if (!endDate) return formatDay(date, { weekday: "long", day: "numeric", month: "long" })
  const covers = (day: string) => date <= day && day <= endDate
  if (covers(today)) return "Sometime this week"
  if (covers(addDays(today, 7))) return "Sometime next week"
  return `Sometime ${slotDates(slot)}`
}
