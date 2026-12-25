const DESTINATIONS = ["/today", "/plan", "/shopping", "/recipes"] as const

export function navigationDestination(href: string): {
  to: (typeof DESTINATIONS)[number]
  search: Record<string, string>
} {
  const fallback = { to: "/recipes" as const, search: {} }
  try {
    const url = new URL(href, "https://manaaki.invalid")
    if (url.origin !== "https://manaaki.invalid") return fallback
    const to = DESTINATIONS.find(destination => destination === url.pathname)
    return to ? { to, search: Object.fromEntries(url.searchParams) } : fallback
  } catch {
    return fallback
  }
}

export function parsePlanDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const date = new Date(`${value}T12:00:00Z`)
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : value
}
