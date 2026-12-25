import { describe, expect, it } from "vitest"

import {
  addMinutes,
  byStartTime,
  clockTimeOn,
  defaultEatAt,
  dishTiming,
  finishIfStartedNow,
  groupIntoMeals,
  isClockTime,
  nextToStart,
  applianceClashes,
  type ApplianceDish,
} from "./mealTiming"

const at = (time: string) => clockTimeOn("2026-12-25", time)
const minutes = (prep: number, cook: number, total = prep + cook) => ({
  prepTimeSeconds: prep * 60,
  performTimeSeconds: cook * 60,
  totalTimeSeconds: total * 60,
})
const ovenDish = (
  id: number,
  from: string,
  until: string,
  temperatures: number[]
): ApplianceDish => ({
  id,
  appliance: "oven",
  temperatures,
  cooking: { from: at(from), until: at(until) },
})

describe("groupIntoMeals", () => {
  it("serves sides, drinks and desserts with the main meal of the day", () => {
    const entries = [
      { id: 1, entryType: "dessert" as const },
      { id: 2, entryType: "lunch" as const },
      { id: 3, entryType: "dinner" as const },
      { id: 4, entryType: "side" as const },
      { id: 5 },
    ]
    expect(
      groupIntoMeals(entries).map(({ meal, entries: served }) => [meal, served.map(e => e.id)])
    ).toEqual([
      ["lunch", [2]],
      ["dinner", [1, 3, 4, 5]],
    ])
  })

  it("puts a side with lunch when there is no dinner, and keeps snacks apart", () => {
    const entries = [
      { entryType: "side" as const },
      { entryType: "snack" as const },
      { entryType: "lunch" as const },
    ]
    expect(
      groupIntoMeals(entries).map(({ meal, entries: served }) => [meal, served.length])
    ).toEqual([
      ["lunch", 2],
      ["snack", 1],
    ])
  })

  it("keeps a dessert on its own when nothing else is planned", () => {
    expect(groupIntoMeals([{ entryType: "dessert" as const }])[0].meal).toBe("dessert")
  })
})

describe("dishTiming", () => {
  it("counts back from the time the dish should be ready", () => {
    const timing = dishTiming(minutes(20, 60), at("15:00"), null)
    expect(timing.startsAt).toEqual(at("13:40"))
    expect(timing.cooking).toEqual({ from: at("14:00"), until: at("15:00") })
  })

  it("takes resting off the end of the cooking", () => {
    const timing = dishTiming(minutes(30, 240, 300), at("15:00"), "rest 30 min")
    expect(timing.startsAt).toEqual(at("10:00"))
    expect(timing.cooking).toEqual({ from: at("10:30"), until: at("14:30") })
  })

  it("treats marinating as time before the cooking", () => {
    const timing = dishTiming(minutes(10, 30, 160), at("19:00"), "marinate 2 h")
    expect(timing.startsAt).toEqual(at("16:20"))
    expect(timing.cooking).toEqual({ from: at("18:30"), until: at("19:00") })
  })

  it("only counts the last stage of a longer note as resting", () => {
    const timing = dishTiming(
      minutes(15, 60, 150),
      at("19:00"),
      "come to room temperature 1 h; rest 15 min"
    )
    expect(timing.cooking).toEqual({ from: at("17:45"), until: at("18:45") })
  })

  it("leaves the start open when the recipe has no usable times", () => {
    expect(dishTiming({}, at("19:00"), null)).toEqual({
      startsAt: null,
      readyAt: at("19:00"),
      cooking: null,
    })
  })
})

describe("applianceClashes", () => {
  it("suggests finishing the earlier dish before the other needs the oven", () => {
    const lamb = ovenDish(1, "10:30", "14:30", [230, 150])
    const potatoes = ovenDish(2, "14:00", "15:00", [200])
    expect(applianceClashes([potatoes, lamb])).toEqual([
      {
        appliance: "oven",
        earlier: lamb,
        later: potatoes,
        overlap: { from: at("14:00"), until: at("14:30") },
        headStart: 30,
      },
    ])
  })

  it("rounds the head start up to five minutes", () => {
    const [clash] = applianceClashes([
      ovenDish(1, "17:00", "18:32", [180]),
      ovenDish(2, "18:20", "19:00", [220]),
    ])
    expect(clash.headStart).toBe(15)
  })

  it("warns without suggesting a head start of more than an hour and a half", () => {
    const [clash] = applianceClashes([
      ovenDish(1, "12:00", "19:00", [140]),
      ovenDish(2, "17:00", "17:30", [220]),
    ])
    expect(clash.overlap).toEqual({ from: at("17:00"), until: at("17:30") })
    expect(clash.headStart).toBeNull()
  })

  it.each([
    [
      "similar temperatures",
      ovenDish(1, "18:00", "19:00", [200]),
      ovenDish(2, "18:30", "19:00", [190]),
    ],
    [
      "times that only touch",
      ovenDish(1, "17:00", "18:00", [150]),
      ovenDish(2, "18:00", "19:00", [200]),
    ],
    [
      "a dish that isn't cooked in an appliance",
      ovenDish(1, "18:00", "19:00", [200]),
      { ...ovenDish(2, "18:30", "19:00", []), appliance: null },
    ],
    [
      "dishes in different appliances",
      ovenDish(1, "18:00", "19:00", [200]),
      { ...ovenDish(2, "18:30", "19:00", []), appliance: "airFryer" as const },
    ],
    [
      "a dish without a cooking time",
      ovenDish(1, "18:00", "19:00", [200]),
      { ...ovenDish(2, "18:30", "19:00", [150]), cooking: null },
    ],
  ])("accepts %s", (_, first, second) => {
    expect(applianceClashes([first, second])).toEqual([])
  })
})

describe("applianceClashes outside the oven", () => {
  it.each(["airFryer", "slowCooker"] as const)(
    "warns when two dishes need the %s at once, whatever the temperature",
    appliance => {
      const potatoes = { ...ovenDish(1, "18:20", "19:00", []), appliance }
      const sprouts = { ...ovenDish(2, "18:48", "19:00", []), appliance }
      expect(applianceClashes([sprouts, potatoes])).toEqual([
        {
          appliance,
          earlier: potatoes,
          later: sprouts,
          overlap: { from: at("18:48"), until: at("19:00") },
          headStart: 15,
        },
      ])
    }
  )
})

describe("nextToStart", () => {
  const dishes = [{ startsAt: at("13:40") }, { startsAt: null }, { startsAt: at("10:00") }]

  it("finds the next start and how far away it is", () => {
    expect(nextToStart(dishes, at("08:40"))).toMatchObject({
      startsAt: at("10:00"),
      minutesAway: 80,
    })
  })

  it("keeps saying to start for ten minutes, then moves on", () => {
    expect(nextToStart(dishes, at("10:05"))?.minutesAway).toBe(-5)
    expect(nextToStart(dishes, at("10:10"))?.startsAt).toEqual(at("13:40"))
  })

  it("has nothing left once every start has passed", () => {
    expect(nextToStart(dishes, at("14:30"))).toBeNull()
  })
})

describe("finishIfStartedNow", () => {
  const soup = { startsAt: at("10:30"), readyAt: at("19:00"), cooking: null }

  it("works out a later finish once the start has been missed", () => {
    expect(finishIfStartedNow(soup, at("12:44"))).toEqual(at("21:14"))
  })

  it.each([
    ["before the start", "09:00"],
    ["while it is still time to start", "10:35"],
    ["once the meal is due", "19:00"],
  ])("says nothing %s", (_, now) => {
    expect(finishIfStartedNow(soup, at(now))).toBeNull()
  })

  it("says nothing for a dish without times", () => {
    expect(finishIfStartedNow({ ...soup, startsAt: null }, at("12:00"))).toBeNull()
  })
})

it("sorts dishes by start time with untimed ones last", () => {
  const starts = [null, at("13:40"), null, at("10:00")].map(startsAt => ({ startsAt }))
  expect(starts.sort(byStartTime).map(dish => dish.startsAt)).toEqual([
    at("10:00"),
    at("13:40"),
    null,
    null,
  ])
})

it("has a sensible time for each meal and rejects anything that isn't a time", () => {
  expect(defaultEatAt("lunch")).toBe("12:30")
  expect(defaultEatAt("dinner")).toBe("19:00")
  expect(defaultEatAt("dessert")).toBe("19:00")
  expect(["00:00", "23:59"].every(isClockTime)).toBe(true)
  expect(["", "24:00", "7:30", "19:60", undefined].some(isClockTime)).toBe(false)
  expect(addMinutes(at("23:50"), 20).getDate()).toBe(26)
})
