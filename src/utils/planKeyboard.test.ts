// @vitest-environment jsdom
import type { KeyboardCoordinateGetter } from "@dnd-kit/core"
import { expect, it } from "vitest"

import { nextPlace } from "./planKeyboard"

type Context = Parameters<KeyboardCoordinateGetter>[1]["context"]

type Place = { id: string; top: number; height: number }

const rect = ({ top, height }: Omit<Place, "id">) => ({
  top,
  height,
  bottom: top + height,
  left: 24,
  right: 388,
  width: 364,
})

function press(code: "ArrowDown" | "ArrowUp", moving: Place, places: Place[]) {
  const containers = places.map(({ id }) => ({
    id,
    disabled: false,
    node: { current: document.createElement("div") },
    data: { current: undefined },
  }))
  const context = {
    active: { id: moving.id },
    over: { id: moving.id },
    collisionRect: rect(moving),
    droppableRects: new Map(places.map(place => [place.id, rect(place)])),
    droppableContainers: {
      getEnabled: () => containers,
      get: (id: string) => containers.find(container => container.id === id),
    },
    scrollableAncestors: [],
  } as unknown as Context
  return nextPlace(new KeyboardEvent("keydown", { code }), {
    active: moving.id,
    currentCoordinates: { x: 24, y: moving.top },
    context,
  })
}

const thursday = { id: "thursday", top: 487, height: 127 }
const soup = { id: "soup", top: 487, height: 56 }
const pie = { id: "pie", top: 558, height: 56 }

it("moves on when the meal measures a fraction of a pixel before its own place", () => {
  const moving = { id: "soup", top: 486.984375, height: 46 }
  expect(press("ArrowDown", moving, [soup, pie, thursday])).toEqual({ x: 24, y: 558 })
})

it("stays put when there is nowhere further to go", () => {
  expect(press("ArrowUp", soup, [soup, pie, thursday])).toBeUndefined()
})
