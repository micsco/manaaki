import type { DndContextProps } from "@dnd-kit/core"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, expect, it, vi } from "vitest"

import { reorderApiHouseholdsMealplansReorderPut } from "../api/generated/sdk.gen"
import type { PlanEntryOut } from "../api/generated/types.gen"
import { mealPlanQueryOptions } from "../hooks/useMealPlan"
import { toastManager } from "../lib/toastManager"
import { fixture } from "../test/fixture"
import { daySlot, weekSlot } from "../utils/planWeeks"
import { PlanBoard } from "./PlanBoard"

const dnd = vi.hoisted(() => ({ props: {} as DndContextProps }))
vi.mock("@dnd-kit/core", async importOriginal => {
  const actual = await importOriginal<typeof import("@dnd-kit/core")>()
  return {
    ...actual,
    DndContext: (props: DndContextProps) => {
      dnd.props = props
      return <actual.DndContext {...props} />
    },
  }
})
vi.mock("../api/generated/sdk.gen", () => ({ reorderApiHouseholdsMealplansReorderPut: vi.fn() }))

const monday = "2026-12-28"
const tuesday = "2026-12-29"
const range = { start: monday, end: tuesday }
const { queryKey } = mealPlanQueryOptions(range.start, range.end)
const entries = fixture<PlanEntryOut[]>([
  { id: 1, date: monday, endDate: null, position: 0, title: "Soup", entryType: "dinner" },
  { id: 2, date: monday, endDate: null, position: 1, title: "Pie", entryType: "dinner" },
  { id: 9, date: monday, endDate: "2027-01-03", position: 0, title: "Curry", entryType: "dinner" },
])
const reorder = vi.mocked(reorderApiHouseholdsMealplansReorderPut)

function renderBoard() {
  const client = new QueryClient()
  client.setQueryData(queryKey, entries)
  render(
    <QueryClientProvider client={client}>
      <PlanBoard
        range={range}
        slots={[weekSlot(monday), daySlot(monday), daySlot(tuesday)]}
        entries={entries}
        today={monday}
        onEdit={vi.fn()}
        renderSlot={(slot, meals) => <div key={`${slot.date}${slot.endDate}`}>{meals}</div>}
      />
    </QueryClientProvider>
  )
  return client
}

async function drop(activeId: number, overId: number | string | null) {
  await act(async () => {
    dnd.props.onDragEnd?.({
      active: { id: activeId },
      over: overId === null ? null : { id: overId },
    } as never)
  })
}

beforeEach(() => {
  reorder.mockReset()
  reorder.mockResolvedValue({ data: undefined, error: undefined })
  vi.spyOn(toastManager, "add").mockReturnValue("toast")
})

it("saves the whole order of a day and shows it straight away", async () => {
  const client = renderBoard()
  await drop(2, 1)
  expect(reorder).toHaveBeenCalledWith({
    body: [{ date: monday, endDate: null, entryIds: [2, 1] }],
  })
  expect(client.getQueryData(queryKey)).toMatchObject([
    { id: 1, position: 1 },
    { id: 2, position: 0 },
    { id: 9, position: 0 },
  ])
  expect(toastManager.add).not.toHaveBeenCalled()
})

it("keeps the new order on screen until the plan catches up", async () => {
  renderBoard()
  await drop(2, 1)
  expect(screen.getAllByRole("button", { name: /^Move / }).map(handle => handle.ariaLabel)).toEqual(
    ["Move Curry", "Move Pie", "Move Soup"]
  )
})

it("gives a week meal a day when it is dropped on one", async () => {
  renderBoard()
  await drop(9, `day:${tuesday}`)
  expect(reorder).toHaveBeenCalledWith({
    body: [
      { date: monday, endDate: "2027-01-03", entryIds: [] },
      { date: tuesday, endDate: null, entryIds: [9] },
    ],
  })
})

it("sends nothing when a meal is dropped where it started or outside the plan", async () => {
  renderBoard()
  await drop(1, 1)
  await drop(1, null)
  expect(reorder).not.toHaveBeenCalled()
})

it.each([
  [409, "The plan changed on another device"],
  [500, "Couldn't move the meal"],
])("puts the meal back and explains a %s", async (status, title) => {
  reorder.mockResolvedValue({ error: {}, response: new Response(null, { status }) } as never)
  const client = renderBoard()
  await drop(2, 1)
  await waitFor(() =>
    expect(toastManager.add).toHaveBeenCalledWith(expect.objectContaining({ title }))
  )
  expect(client.getQueryData(queryKey)).toEqual(entries)
})

it("puts the meal back when the request never reaches Mealie", async () => {
  reorder.mockRejectedValue(new TypeError("offline"))
  const client = renderBoard()
  await drop(2, 1)
  await waitFor(() => expect(toastManager.add).toHaveBeenCalled())
  expect(client.getQueryData(queryKey)).toEqual(entries)
})

it("offers a labelled handle for every meal and describes moves in words", () => {
  renderBoard()
  expect(screen.getByRole("button", { name: "Move Curry" })).toBeInTheDocument()
  const said = dnd.props.accessibility?.announcements?.onDragOver({
    active: { id: 1 },
    over: { id: 2 },
  } as never)
  expect(said).toMatch(/^Soup is over Monday,? 28 December, position 2 of 2\.$/)
})
