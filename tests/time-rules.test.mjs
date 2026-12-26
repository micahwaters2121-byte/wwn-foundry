import { describe, expect, it } from "vitest";
import {
  CALENDARS, calendarProblems, dateOf, dayPhase, daysCrossed, formatDate, formatTime, HOUR,
  monthGrid, seasonOf, secondsUntilHour, shiftMonth, timeOf, toCoreConfig
} from "../module/rules/calendar.mjs";
import { CLIMATES, CONDITIONS, rollWeather, weatherEffects } from "../module/rules/weather.mjs";
import {
  carryingCapacity, consume, dailyNeeds, forageDifficulty, forageYield, pace, porterCount, privation, supplyLoad, thirstyPeople
} from "../module/rules/travel.mjs";
import { burn, checkDue, lightKind, TURN, turnsLeft, turnsToCheck } from "../module/rules/dungeon.mjs";

const greg = CALENDARS.gregorian;

describe("calendar", () => {
  it("starts at midnight on 1 January of year 1", () => {
    expect(dateOf(greg, 0)).toMatchObject({ year: 1, month: 0, day: 1, hour: 0, weekday: 0 });
  });

  it("agrees with the real calendar, weekdays and leap years included", () => {
    const epoch = Date.UTC(2000, 0, 1) / 1000;
    const base = timeOf(greg, { year: 2000 });
    for (let d = -200000; d < 80000; d += 97) {
      const real = new Date((epoch + d * 86400) * 1000);
      const ours = dateOf(greg, base + d * 86400);
      expect([ours.year, ours.month, ours.day, (ours.weekday + 1) % 7])
        .toEqual([real.getUTCFullYear(), real.getUTCMonth(), real.getUTCDate(), real.getUTCDay()]);
    }
  });

  it("round-trips dates in every calendar, including before time zero", () => {
    for (const cal of Object.values(CALENDARS)) {
      for (let t = -9e9; t < 9e10; t += 777777777) {
        expect(timeOf(cal, dateOf(cal, t))).toBe(t);
      }
    }
  });

  it("pulls a day past the end of the month back to its last day", () => {
    expect(dateOf(greg, timeOf(greg, { year: 2025, month: 1, day: 31 })).day).toBe(28);
    expect(dateOf(greg, timeOf(greg, { year: 2024, month: 1, day: 31 })).day).toBe(29);
  });

  it("handles interval leap years and longer days", () => {
    const cal = { ...CALENDARS.even, leap: { rule: "interval", interval: 5, start: 5 }, hoursPerDay: 30,
      months: CALENDARS.even.months.map((m, i) => (i === 11 ? { ...m, leapDays: 31 } : m)) };
    expect(dateOf(cal, timeOf(cal, { year: 5, month: 11, day: 31, hour: 29 }))).toMatchObject({ year: 5, month: 11, day: 31, hour: 29 });
    expect(dateOf(cal, timeOf(cal, { year: 6 }) - 1)).toMatchObject({ year: 5, day: 31 });
  });

  it("wraps seasons round the year end", () => {
    expect(greg.seasons[seasonOf(greg, 0, 5)].kind).toBe("winter");
    expect(greg.seasons[seasonOf(greg, 2, 19)].kind).toBe("winter");
    expect(greg.seasons[seasonOf(greg, 2, 20)].kind).toBe("spring");
  });

  it("builds a month grid", () => {
    const grid = monthGrid(greg, 2026, 11); // 1 December 2026 is a Tuesday
    expect(grid[0]).toEqual([null, 1, 2, 3, 4, 5, 6]);
    expect(grid.flat().filter(Boolean)).toHaveLength(31);
  });

  it("moves between months and to an hour of the day", () => {
    expect(shiftMonth(greg, 2026, 0, -1)).toEqual({ year: 2025, month: 11 });
    expect(shiftMonth(greg, 2026, 11, 1)).toEqual({ year: 2027, month: 0 });
    expect(secondsUntilHour(greg, 22 * HOUR, 6)).toBe(8 * HOUR);
    expect(secondsUntilHour(greg, 6 * HOUR, 6)).toBe(24 * HOUR);
    expect(daysCrossed(greg, 23 * HOUR, 25 * HOUR)).toBe(1);
  });

  it("formats and names the time of day", () => {
    const date = dateOf(greg, timeOf(greg, { year: 2026, month: 11, day: 22, hour: 13, minute: 5 }));
    expect(formatDate(greg, date)).toBe("Tuesday, 22 December 2026");
    expect(formatTime(date)).toBe("13:05");
    expect(formatTime(date, true)).toBe("1:05 PM");
    expect(dayPhase(greg, date)).toBe("day");
    expect(dayPhase(greg, { ...date, hour: 2 })).toBe("night");
  });

  it("accepts the presets and explains a broken calendar", () => {
    for (const cal of Object.values(CALENDARS)) expect(calendarProblems(cal)).toEqual([]);
    expect(calendarProblems({ name: "", months: [], weekdays: [], hoursPerDay: 0, yearZero: 1 }).length).toBeGreaterThan(3);
  });

  it("converts to Foundry's calendar shape", () => {
    const core = toCoreConfig(greg);
    expect(core.days.daysPerYear).toBe(365);
    expect(core.months.values[1]).toMatchObject({ ordinal: 2, days: 28, leapDays: 29 });
    expect(core.seasons.values[0]).toMatchObject({ monthStart: 3, dayStart: 20, monthEnd: 6, dayEnd: 19 });
  });
});

describe("weather", () => {
  it("always gives a known condition", () => {
    for (const climate of CLIMATES) for (const season of ["spring", "summer", "autumn", "winter"]) {
      for (let i = 0; i < 50; i++) expect(CONDITIONS).toHaveProperty(rollWeather({ climate, season, previous: "clear" }).key);
    }
  });
  it("only snows when it is freezing", () => {
    for (let i = 0; i < 300; i++) {
      const w = rollWeather({ climate: "mountain", season: "autumn" });
      if (w.key === "snow") expect(w.temp).toBeLessThanOrEqual(32);
    }
  });
  it("marks foul and harsh weather", () => {
    expect(weatherEffects({ key: "storm", temp: 50 })).toEqual({ foul: true, harsh: true, hot: false });
    expect(weatherEffects({ key: "clear", temp: 20 })).toEqual({ foul: false, harsh: true, hot: false });
  });
});

describe("travel", () => {
  it("counts a ridden horse as a light carrier that still eats", () => {
    expect(carryingCapacity({ riddenHorse: 2, mule: 1 })).toBe(10 + carryingCapacity({ mule: 1 }));
    expect(dailyNeeds({ people: 1, carriers: { riddenHorse: 1 }, grazing: false })).toEqual(dailyNeeds({ people: 1, carriers: { horse: 1 }, grazing: false }));
  });
  it("applies road, foul weather and snow to pace", () => {
    expect(pace({ terrain: "plains" })).toBe(3);
    expect(pace({ terrain: "plains", road: true, foul: true })).toBe(3);
    expect(pace({ terrain: "denseForest", foul: true })).toBe(0.75);
    expect(pace({ terrain: "lightForest", deepSnow: true })).toBeCloseTo(0.2);
  });

  it("counts porters, loads and supply weight", () => {
    expect(porterCount({ porter: 2, litter: 1, mule: 3 })).toBe(4);
    expect(carryingCapacity({ mule: 2, packHorse: 1 })).toBe(60);
    expect(supplyLoad({ food: 15, water: 2, fuel: 1, fodder: 1 })).toBe(9 + 2 + 4 + 2);
  });

  it("charges for water, fuel and fodder only where they can't be found", () => {
    expect(dailyNeeds({ people: 4, carriers: { mule: 1 }, freeWater: true, freeFuel: true })).toEqual({ food: 4, water: 0, fuel: 0, fodder: 0 });
    expect(dailyNeeds({ people: 4, carriers: { mule: 1, horse: 1 }, grazing: false, hot: true })).toEqual({ food: 4, water: 32, fuel: 1, fodder: 3 });
  });

  it("eats the oldest foraged food first and spoils what is left", () => {
    const r = consume({ food: 10, fresh: [{ units: 3, days: 3 }, { units: 5, days: 1 }] }, { food: 4, water: 0, fuel: 0, fodder: 0 });
    expect(r.supplies.food).toBe(10);
    expect(r.spoiled).toBe(1);
    expect(r.supplies.fresh).toEqual([{ units: 3, days: 2 }]);
  });

  it("reports shortfalls, animals going thirsty before people", () => {
    const needs = dailyNeeds({ people: 4, carriers: { mule: 1 }, freeFuel: true });
    const r = consume({ food: 3, water: 5 }, needs);
    expect(r.short).toMatchObject({ food: 1, water: 3 });
    expect(thirstyPeople(r.short, needs, 4)).toBe(0);
    expect(thirstyPeople(consume({ water: 1 }, needs).short, needs, 4)).toBe(3);
  });

  it("adds System Strain for going without", () => {
    expect(privation({ food: 0, water: 0 }, { hungry: true })).toEqual({ strain: 0, food: 1, water: 0, rested: false });
    expect(privation({ food: 1, water: 0 }, { hungry: true, thirsty: true }).strain).toBe(3);
    expect(privation({ food: 0, water: 1 }, { thirsty: true, cold: true, harsh: true }).strain).toBe(4);
    expect(privation({ food: 2, water: 0 }, {})).toEqual({ strain: 0, food: 0, water: 0, rested: true });
  });

  it("sets foraging difficulty and yield", () => {
    expect(forageDifficulty({ terrain: "desert", fullDay: true, streak: 1 })).toBe(11);
    expect(forageDifficulty({ terrain: "sea" })).toBeNull();
    expect(forageYield(1, [-1, -1])).toBe(1);
    expect(forageYield(6, [3, 2, 1])).toBe(10);
    expect(forageYield(1, [-1], { native: true })).toBe(2);
  });
});

describe("dungeon turns", () => {
  it("checks for encounters on schedule", () => {
    expect([1, 2, 3, 4, 5, 6].filter(t => checkDue(t, 3))).toEqual([3, 6]);
    expect(checkDue(4, 0)).toBe(false);
    expect(turnsToCheck(4, 3)).toBe(2);
    expect(turnsToCheck(3, 0)).toBeNull();
  });

  it("burns lights down, warns on the last turn, and puts them out", () => {
    const torch = { id: "a", remaining: 6 * TURN, max: 6 * TURN };
    expect(burn([torch], 5 * TURN)).toMatchObject({ out: [], low: [{ id: "a", remaining: TURN }] });
    expect(burn([torch], 6 * TURN)).toMatchObject({ lights: [], out: [{ id: "a" }] });
    expect(burn([torch], -TURN).lights[0].remaining).toBe(6 * TURN);
    expect(burn([{ id: "m", remaining: null }], 99999).lights).toHaveLength(1);
    expect(turnsLeft(601)).toBe(2);
  });

  it("recognises light sources by name", () => {
    expect(lightKind("Tinder box and 3 torches")).toEqual({ kind: "torch", bundle: 3 });
    expect(lightKind("Torch")).toEqual({ kind: "torch", bundle: 1 });
    expect(lightKind("Oil, one pint")).toEqual({ kind: "oil" });
    expect(lightKind("Hooded Lantern")).toEqual({ kind: "lantern", bundle: 0 });
    expect(lightKind("Lantern, tinder box, and 2 pint flasks of oil")).toEqual({ kind: "lantern", bundle: 2 });
    expect(lightKind("Foil cape")).toBeNull();
  });
});

import { precipitationIntensity } from "../module/rules/weather.mjs";

describe("weather tables by region", () => {
  it("reads the precipitation table", () => {
    expect([1, 8, 15].map(precipitationIntensity)).toEqual(["violent", "violent", "violent"]);
    expect([2, 4, 9, 11, 16, 18].every(r => precipitationIntensity(r) === "moderate")).toBe(true);
    expect([5, 7, 12, 14, 19, 20].every(r => precipitationIntensity(r) === "mild")).toBe(true);
  });
  it("rains more in the tropics than the desert", () => {
    const wet = climate => {
      let n = 0;
      for (let i = 0; i < 2000; i++) if (["drizzle", "rain", "storm", "fog"].includes(rollWeather({ climate, season: "spring" }).key)) n++;
      return n;
    };
    expect(wet("tropical")).toBeGreaterThan(wet("temperate"));
    expect(wet("temperate")).toBeGreaterThan(wet("arid"));
  });
});
