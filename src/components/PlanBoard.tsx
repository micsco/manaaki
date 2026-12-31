import {
  type Announcements,
  closestCenter,
  closestCorners,
  type CollisionDetection,
  DndContext,
  type DragEndEvent,
  type DragOverEvent,
  DragOverlay,
  KeyboardSensor,
  type Modifier,
  PointerSensor,
  pointerWithin,
  type UniqueIdentifier,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core"
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import { mdiDragVertical } from "@mdi/js"
import { useQueryClient } from "@tanstack/react-query"
import { type ReactNode, useEffect, useRef, useState } from "react"

import { reorderApiHouseholdsMealplansReorderPut } from "../api/generated/sdk.gen"
import type { PlanEntryOut } from "../api/generated/types.gen"
import { mealPlanQueryOptions } from "../hooks/useMealPlan"
import { toastManager } from "../lib/toastManager"
import { useHoldAppUpdate } from "../pwa/updateHolds"
import {
  applyOrder,
  changedSlots,
  moveEntry,
  type PlanLists,
  planLists,
  slotFromId,
  slotHolding,
  slotId,
} from "../utils/planOrder"
import { type PlanSlot, slotLabel } from "../utils/planWeeks"
import { Icon } from "./Icon"
import { entryTitle } from "./MealPlanEntryCard"
import { MealStory } from "./MealStory"

const CONFLICT = 409

const AUTO_SCROLL = { threshold: { x: 0, y: 0.12 }, acceleration: 5 }

const verticalOnly: Modifier = ({ transform }) => ({ ...transform, x: 0 })

const nearestMeal: CollisionDetection = args => {
  const underPointer = pointerWithin(args)
  const hits = underPointer.length > 0 ? underPointer : closestCorners(args).slice(0, 1)
  const meal = hits.find(hit => typeof hit.id === "number")
  if (meal) return [meal]
  const slot = hits[0]
  if (!slot) return []
  const meals = args.droppableContainers.filter(item => item.data.current?.slot === slot.id)
  return meals.length > 0
    ? closestCenter({ ...args, droppableContainers: meals }).slice(0, 1)
    : [slot]
}

function SortableMeal({
  entry,
  slot,
  disabled,
  onEdit,
}: {
  entry: PlanEntryOut
  slot: string
  disabled: boolean
  onEdit: () => void
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: entry.id,
    data: { slot },
    disabled,
    attributes: { roleDescription: "movable meal" },
  })
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={isDragging ? "opacity-40" : ""}
    >
      <MealStory
        entry={entry}
        onEdit={onEdit}
        handle={
          <button
            type="button"
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            data-move-handle={entry.id}
            aria-label={`Move ${entryTitle(entry)}`}
            title="Drag to another place or day"
            className="inline-flex size-11 cursor-grab touch-none items-center justify-center rounded-full text-gray-500 hover:bg-gray-800 hover:text-white focus-visible:bg-gray-800 focus-visible:outline-2 focus-visible:outline-orange-400"
          >
            <Icon path={mdiDragVertical} size={0.85} aria-hidden={true} />
          </button>
        }
      />
    </div>
  )
}

function SlotMeals({ slot, ids, children }: { slot: string; ids: number[]; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: slot })
  return (
    <SortableContext id={slot} items={ids} strategy={verticalListSortingStrategy}>
      <div
        ref={setNodeRef}
        className={`grid gap-4 rounded-lg ${ids.length > 0 ? "mb-2" : "min-h-2"} ${isOver ? "outline-2 outline-offset-4 outline-orange-500/50 outline-dashed" : ""}`}
      >
        {children}
      </div>
    </SortableContext>
  )
}

export function PlanBoard({
  range,
  slots,
  entries,
  today,
  onEdit,
  renderSlot,
}: {
  range: { start: string; end: string }
  slots: PlanSlot[]
  entries: PlanEntryOut[]
  today: string
  onEdit: (entry: PlanEntryOut) => void
  renderSlot: (slot: PlanSlot, meals: ReactNode, count: number) => ReactNode
}) {
  const queryClient = useQueryClient()
  const [activeId, setActiveId] = useState<number | null>(null)
  const [dragged, setDragged] = useState<{ lists: PlanLists; from: PlanEntryOut[] } | null>(null)
  const [saving, setSaving] = useState(false)
  const board = useRef<HTMLDivElement>(null)
  const movedByKeyboard = useRef<number | null>(null)
  useHoldAppUpdate(saving || activeId !== null, "moving a planned meal")
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )
  useEffect(() => {
    if (activeId !== null || movedByKeyboard.current === null) return
    const handle = `[data-move-handle="${movedByKeyboard.current}"]`
    movedByKeyboard.current = null
    if (document.activeElement === document.body)
      board.current?.querySelector<HTMLElement>(handle)?.focus()
  }, [activeId])
  const savedLists = planLists(slots, entries)
  const lists = dragged?.from === entries ? dragged.lists : savedLists
  const byId = new Map(entries.map(entry => [entry.id, entry]))
  const active = activeId === null ? undefined : byId.get(activeId)

  function describe(id: UniqueIdentifier): string {
    const entry = typeof id === "number" ? byId.get(id) : undefined
    return entry ? entryTitle(entry) : "the meal"
  }

  function place(id: UniqueIdentifier): string {
    const slot = slotHolding(lists, id)
    if (!slot) return ""
    const label = slotLabel(slotFromId(slot), today)
    if (typeof id === "string") return label
    return `${label}, position ${lists[slot].indexOf(id) + 1} of ${lists[slot].length}`
  }

  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${describe(active.id)}. ${place(active.id)}.`,
    onDragOver: ({ active, over }) =>
      over ? `${describe(active.id)} is over ${place(over.id)}.` : undefined,
    onDragEnd: ({ active, over }) =>
      over
        ? `${describe(active.id)} was dropped. ${place(over.id)}.`
        : `${describe(active.id)} was put back.`,
    onDragCancel: ({ active }) => `Move cancelled. ${describe(active.id)} was put back.`,
  }

  function stopDragging() {
    setActiveId(null)
    setDragged(null)
  }

  function moveBetweenSlots({ active, over }: DragOverEvent) {
    if (!over || typeof active.id !== "number") return
    if (slotHolding(lists, active.id) === slotHolding(lists, over.id)) return
    setDragged({ lists: moveEntry(lists, active.id, over.id), from: entries })
  }

  async function drop({ active, over }: DragEndEvent) {
    setActiveId(null)
    if (!over || typeof active.id !== "number") {
      setDragged(null)
      return
    }
    const next = moveEntry(lists, active.id, over.id)
    const changes = changedSlots(savedLists, next)
    if (changes.length === 0) {
      setDragged(null)
      return
    }
    setDragged({ lists: next, from: entries })
    setSaving(true)
    const { queryKey } = mealPlanQueryOptions(range.start, range.end)
    await queryClient.cancelQueries({ queryKey })
    queryClient.setQueryData(queryKey, current => current && applyOrder(current, changes))
    try {
      const result = await reorderApiHouseholdsMealplansReorderPut({ body: changes })
      if (result.error !== undefined) {
        queryClient.setQueryData(queryKey, entries)
        const conflict = result.response?.status === CONFLICT
        toastManager.add({
          title: conflict ? "The plan changed on another device" : "Couldn't move the meal",
          description: conflict
            ? "Here's the latest version. Try moving the meal again."
            : "Your plan hasn't changed. Please try again.",
        })
      }
    } catch {
      queryClient.setQueryData(queryKey, entries)
      toastManager.add({
        title: "Couldn't move the meal",
        description: "Your plan hasn't changed. Please try again.",
      })
    } finally {
      setDragged(null)
      setSaving(false)
      void queryClient.invalidateQueries({ queryKey: ["mealplan"] })
    }
  }

  return (
    <DndContext
      id="meal-plan"
      sensors={sensors}
      autoScroll={AUTO_SCROLL}
      collisionDetection={nearestMeal}
      accessibility={{
        announcements,
        screenReaderInstructions: {
          draggable:
            "Press space to pick up the meal, the arrow keys to move it, space again to drop it, or escape to cancel.",
        },
      }}
      onDragStart={({ active, activatorEvent }) => {
        if (typeof active.id !== "number") return
        setActiveId(active.id)
        movedByKeyboard.current = activatorEvent instanceof KeyboardEvent ? active.id : null
      }}
      onDragOver={moveBetweenSlots}
      onDragEnd={event => void drop(event)}
      onDragCancel={stopDragging}
    >
      <div ref={board}>
        {slots.map(slot => {
          const id = slotId(slot)
          const ids = lists[id]
          return renderSlot(
            slot,
            <SlotMeals slot={id} ids={ids}>
              {ids.map(entryId => {
                const entry = byId.get(entryId)
                return (
                  entry && (
                    <SortableMeal
                      key={entryId}
                      entry={entry}
                      slot={id}
                      disabled={saving}
                      onEdit={() => onEdit(entry)}
                    />
                  )
                )
              })}
            </SlotMeals>,
            ids.length
          )
        })}
      </div>
      <DragOverlay modifiers={[verticalOnly]}>
        {active && (
          <div className="flex items-center gap-2 rounded-lg border border-orange-500/60 bg-gray-900 px-3 py-2 font-serif text-lg font-bold text-gray-100 shadow-xl">
            <Icon path={mdiDragVertical} size={0.85} aria-hidden={true} />
            <span className="truncate">{entryTitle(active)}</span>
          </div>
        )}
      </DragOverlay>
    </DndContext>
  )
}
