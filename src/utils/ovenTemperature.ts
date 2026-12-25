const READING =
  /(?<fanBefore>\bfan(?:\s+oven)?[\s:]*)?\b(?<value>\d{3})(?!\d)\s*(?<degrees>°|º|˚|degrees?\b)?\s*(?:(?<unit>celsius|fahrenheit|[cf])\b)?(?<fanAfter>\s*\(?\s*fan\b)?/gi
const SENTENCES = /[^.!?\n]+[.!?]*/g
const DUTCH_OVEN = /\bdutch ovens?\b/gi
const OVEN = /\bovens?\b/i
const OVEN_COOKING = /\b(?:ovens?|bak(?:e|ing)|roast(?:ing)?)\b/i
const AIR_FRYER = /\bair[\s-]?fr(?:y|ie)/i
const FOOD_READING =
  /\b(?:internal|thermometer|registers?|reads?|reach(?:es|ed)?)\b(?:\W+\w+){0,3}\W*$/i
const OVEN_READING = /\bovens?\b(?:\W+\w+){0,3}\W*$/i

const COOLEST_OVEN = 100
const HOTTEST_OVEN = 260
const FAN_DIFFERENCE = 20
const LOWEST_UNMARKED_FAHRENHEIT = 275
const SAME_SETTING = 5

type Reading = { celsius: number; fan: boolean }

function toCelsius(value: number, unit: string | undefined): number {
  const fahrenheit = unit ? /^f/i.test(unit) : value >= LOWEST_UNMARKED_FAHRENHEIT
  return fahrenheit ? Math.round(((value - 32) * 5) / 9 / 10) * 10 : value
}

function isFoodReading(before: string): boolean {
  return FOOD_READING.test(before) && !OVEN_READING.test(before)
}

function ovenReadings(sentence: string): Reading[] {
  return [...sentence.matchAll(READING)].flatMap(match => {
    const { value, degrees, unit, fanBefore, fanAfter } = match.groups ?? {}
    const fan = Boolean(fanBefore || fanAfter)
    if (!degrees && !unit && !fan) return []
    if (isFoodReading(sentence.slice(0, match.index))) return []
    const celsius = toCelsius(Number(value), unit)
    return celsius >= COOLEST_OVEN && celsius <= HOTTEST_OVEN ? [{ celsius, fan }] : []
  })
}

function conventionalSettings(readings: Reading[]): number[] {
  const conventional = readings.filter(reading => !reading.fan)
  return conventional.length > 0
    ? conventional.map(reading => reading.celsius)
    : readings.map(reading => reading.celsius + FAN_DIFFERENCE)
}

function isAirFryerOnly(sentence: string): boolean {
  return AIR_FRYER.test(sentence) && !OVEN.test(sentence)
}

export function ovenTemperatures(steps: string[]): number[] {
  const sentences = steps.flatMap(step => step.replace(DUTCH_OVEN, "pot").match(SENTENCES) ?? [])
  if (!sentences.some(sentence => OVEN_COOKING.test(sentence))) return []
  const settings: number[] = []
  for (const sentence of sentences) {
    if (isAirFryerOnly(sentence)) continue
    for (const setting of conventionalSettings(ovenReadings(sentence))) {
      if (!settings.some(known => Math.abs(known - setting) <= SAME_SETTING)) settings.push(setting)
    }
  }
  return settings
}

export function needDifferentOvenTemperatures(first: number[], second: number[]): boolean {
  return first.some(a => second.some(b => Math.abs(a - b) > SAME_SETTING * 2))
}
