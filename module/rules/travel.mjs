/**
 * Overland travel, supplies, privation and foraging, with no Foundry dependency.
 */

/**
 * mph: walking or wagon pace. forage: Survive difficulty (null where there is
 * nothing to forage). barren: water and firewood must be carried. scoutDays:
 * days to look over a six-mile hex.
 */
export const TERRAINS = {
  plains: { mph: 3, forage: 9, scoutDays: 1 },
  lightForest: { mph: 2, forage: 8, scoutDays: 1 },
  denseForest: { mph: 1.5, forage: 8, scoutDays: 1 },
  hills: { mph: 1.5, forage: 9, scoutDays: 1 },
  desert: { mph: 2, forage: 12, barren: true, scoutDays: 1 },
  swamp: { mph: 1, forage: 8, scoutDays: 2 },
  mountains: { mph: 0.5, forage: 9, scoutDays: 3 },
  wasteland: { mph: 0.5, forage: 14, barren: true, scoutDays: 3 },
  sea: { mph: 6, forage: null, barren: true, scoutDays: 1 }
};

/** Encounter die by how dangerous a region is; 0 means no checks. */
export const DANGERS = { 6: "dangerous", 8: "ordinary", 10: "patrolled", 12: "quiet", 0: "none" };

export const TRAVEL_HOURS = 10;
export const HALF_DAY = 5;
export const ACTIVITIES = ["travel", "forageHalf", "forageFull", "scout", "hold"];
export const FORAGE_SPOILS = 3;

/** Encumbrance carried, and the food and fodder a day costs. */
export const CARRIERS = {
  horse: { load: 20, size: "large" },
  riddenHorse: { load: 5, size: "large" },
  packHorse: { load: 30, size: "large" },
  mule: { load: 15, size: "small" },
  porter: { load: 12, size: "person" },
  litter: { load: 30, size: "person", people: 2 }
};
const FODDER = { large: 2, small: 1, person: 0 };
const BEAST_WATER = { large: 8, small: 4, person: 0 };

/** Miles per hour over a terrain. */
export function pace({ terrain, road = false, foul = false, deepSnow = false }) {
  const base = TERRAINS[terrain]?.mph ?? 0;
  if (terrain === "sea") return base;
  return base * (road ? 2 : 1) * (foul ? 0.5 : 1) * (deepSnow ? 0.1 : 1);
}

export const roundMiles = n => Math.round(n * 10) / 10;

/** Extra people who come with the pack train. */
export function porterCount(carriers = {}) {
  return Object.entries(CARRIERS).reduce((n, [k, c]) => n + (c.size === "person" ? (carriers[k] ?? 0) * (c.people ?? 1) : 0), 0);
}

export function carryingCapacity(carriers = {}) {
  return Object.entries(CARRIERS).reduce((n, [k, c]) => n + (carriers[k] ?? 0) * c.load, 0);
}

/** Encumbrance of the shared supplies. Fodder is counted in small-beast days. */
export function supplyLoad({ food = 0, water = 0, fuel = 0, fodder = 0, fresh = [] }) {
  const packed = Math.floor(food / 7) * 4 + (food % 7);
  return packed + water + fuel * 4 + fodder * 2 + fresh.reduce((n, f) => n + f.units, 0);
}

/** What one day costs the whole party. */
export function dailyNeeds({ people, carriers = {}, freeWater = false, freeFuel = false, grazing = true, hot = false }) {
  let fodder = 0;
  let beastWater = 0;
  for (const [k, c] of Object.entries(CARRIERS)) {
    fodder += (carriers[k] ?? 0) * FODDER[c.size];
    beastWater += (carriers[k] ?? 0) * BEAST_WATER[c.size];
  }
  return {
    food: people,
    water: freeWater ? 0 : (people + beastWater) * (hot ? 2 : 1),
    fuel: freeFuel ? 0 : 1,
    fodder: grazing ? 0 : fodder
  };
}

/**
 * Use up a day's supplies: foraged food first, oldest before newest. People
 * drink before animals do, so a water shortfall falls on the beasts first.
 * Foraged food that is left ages a day and spoils.
 */
export function consume(supplies, needs) {
  const next = { food: supplies.food ?? 0, water: supplies.water ?? 0, fuel: supplies.fuel ?? 0, fodder: supplies.fodder ?? 0 };
  const short = {};
  let hunger = needs.food;
  let spoiled = 0;
  const fresh = [];
  for (const f of [...(supplies.fresh ?? [])].sort((a, b) => a.days - b.days)) {
    const eaten = Math.min(f.units, hunger);
    hunger -= eaten;
    const units = f.units - eaten;
    if (!units) continue;
    if (f.days <= 1) spoiled += units;
    else fresh.push({ units, days: f.days - 1 });
  }
  const take = (key, amount) => {
    const used = Math.min(next[key], amount);
    next[key] -= used;
    short[key] = amount - used;
  };
  take("food", hunger);
  take("water", needs.water);
  take("fuel", needs.fuel);
  take("fodder", needs.fodder);
  return { supplies: { ...next, fresh }, short, spoiled };
}

/** People left without water, once the animals' share has gone first. */
export function thirstyPeople(short, needs, people, hot = false) {
  if (!short.water || !needs.water) return 0;
  const each = hot ? 2 : 1;
  const forPeople = needs.water - short.water;
  return Math.max(0, people - Math.floor(forPeople / each));
}

/**
 * One person's privation for a day and night.
 * @param {{food:number, water:number}} days   days already gone without each
 * @returns {{strain:number, food:number, water:number, rested:boolean}}
 */
export function privation(days, { hungry = false, thirsty = false, cold = false, harsh = false }) {
  let strain = 0;
  if (hungry && days.food > 0) strain += 1;
  if (thirsty) strain += days.water > 0 ? 3 : 2;
  if (cold && harsh) strain += 1;
  return {
    strain,
    food: hungry ? days.food + 1 : 0,
    water: thirsty ? days.water + 1 : 0,
    rested: !hungry && !thirsty && !cold
  };
}

/** Difficulty of a foraging check. */
export function forageDifficulty({ terrain, fullDay = false, streak = 0 }) {
  const base = TERRAINS[terrain]?.forage;
  return base == null ? null : base - (fullDay ? 2 : 0) + streak;
}

/** Units found on a success: 1d6 plus every forager's Survive, from 1 to 10. */
export function forageYield(die, skills, { native = false } = {}) {
  const total = die + skills.reduce((n, s) => n + s, 0);
  return Math.min(10, Math.max(native ? 2 : 1, total));
}
