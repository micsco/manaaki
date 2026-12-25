import { describe, expect, it } from "vitest"

import { needDifferentOvenTemperatures, ovenTemperatures } from "./ovenTemperature"

describe("ovenTemperatures", () => {
  it.each([
    ["Heat the oven to 200°C.", [200]],
    ["Preheat your oven to 210°C (190°C fan).", [210]],
    ["Heat the oven to 220°C conventional / 200°C fan.", [220]],
    ["Heat oven to 190C/170C fan/gas 5. Halve the peppers.", [190]],
    ["Heat oven to 200C/fan 180C/gas 6.", [200]],
    ["Preheat the oven to 200°C, 180 fan, gas mark 6.", [200]],
    ["Preheat the oven to 200°C, fan 180°C, gas mark 6.", [200]],
    ["Preheat the oven to 400°F (200°C).", [200]],
    ["Preheat oven to 375°F (190°C) and line a baking sheet.", [190]],
    ["Preheat the oven to 180°C/350°F/gas 4.", [180]],
    ["Bake in the oven at 200 degrees C for 20 minutes.", [200]],
    ["Bake in a preheated oven at 180 degrees Celsius.", [180]],
    ["Pre-heat your oven to 180ºC (160ºC fan).", [180]],
    ["Preheat the oven (usually around 230˚C).", [230]],
  ])("reads the conventional setting from %s", (step, expected) => {
    expect(ovenTemperatures([step])).toEqual(expected)
  })

  it.each([
    ["Heat the oven to 170°C (fan)", [190]],
    ["Heat a fan oven 180C.", [200]],
  ])("converts a fan-only setting: %s", (step, expected) => {
    expect(ovenTemperatures([step])).toEqual(expected)
  })

  it.each([
    ["Preheat oven to 350F.", [180]],
    ["Heat the oven to 425°F.", [220]],
    ["Preheat the oven to 425 degrees.", [220]],
    ["Arrange a rack in center of oven; preheat to 400°.", [200]],
  ])("converts Fahrenheit, even when the unit is left out: %s", (step, expected) => {
    expect(ovenTemperatures([step])).toEqual(expected)
  })

  it("keeps every setting in the order the recipe uses them", () => {
    expect(
      ovenTemperatures([
        "Heat the oven to 230C/210C fan/gas 8.",
        "Roast for 20 minutes, then turn the heat down to 180C/160C fan/gas 4.",
        "Return to the oven at 180C.",
      ])
    ).toEqual([230, 180])
  })

  it("ignores temperatures that belong to the food", () => {
    expect(
      ovenTemperatures([
        "Preheat the oven to 200°C.",
        "Roast until a thermometer inserted into the thickest part registers 165°.",
        "The thigh should read 165F/75C.",
        "Medium pink is around 60˚C, never go further than 70˚C.",
      ])
    ).toEqual([200])
  })

  it("still reads the setting when the oven itself reaches it", () => {
    expect(ovenTemperatures(["When the oven reaches 220°C, put the tray in."])).toEqual([220])
  })

  it.each([
    ["Set the air fryer to 200C and cook for 40 minutes."],
    ["Heat the oil in a large Dutch oven, then simmer at 100°C."],
    ["Simmer gently for 200 minutes with 180 g of rice."],
    ["Transfer to a 200 degrees F oven to keep warm."],
    ["Preheat the oven."],
  ])("finds no oven setting in %s", step => {
    expect(ovenTemperatures([step])).toEqual([])
  })
})

describe("needDifferentOvenTemperatures", () => {
  it.each([
    [[150], [200], true],
    [[230, 150], [200], true],
    [[200], [190], false],
    [[180], [180], false],
    [[220, 180], [180], true],
    [[200], [], false],
  ])("compares %j with %j", (first, second, expected) => {
    expect(needDifferentOvenTemperatures(first, second)).toBe(expected)
  })
})
