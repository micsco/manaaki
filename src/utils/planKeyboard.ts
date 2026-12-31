import type { KeyboardCoordinateGetter } from "@dnd-kit/core"
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable"

const NUDGE: Record<string, number> = { ArrowDown: 1, ArrowUp: -1 }

// A meal can measure a fraction of a pixel before its own place, which then counts as the next one
export const nextPlace: KeyboardCoordinateGetter = (event, args) => {
  const { collisionRect } = args.context
  if (!collisionRect) return sortableKeyboardCoordinates(event, args)
  const top = collisionRect.top + (NUDGE[event.code] ?? 0)
  const context = { ...args.context, collisionRect: { ...collisionRect, top } }
  return sortableKeyboardCoordinates(event, { ...args, context })
}
