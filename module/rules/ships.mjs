/**
 * Ship rules with no Foundry dependency: what fittings and neglect do to a
 * hull, crew strength, supplies, gunnery, boarding and the sums after a fight.
 * The ships, weapons, fittings and ship actions themselves are content, and
 * come from a module or from items the GM makes.
 */
export const SIZES = ["small", "medium", "large"];
/** Closest first. "beyond" is out of the fight unless the pursuer closes again. */
export const RANGES = ["abreast", "near", "far", "sighted", "beyond"];
export const OFFICES = ["captain", "helmsman", "bosun", "gunner", "arms"];
export const PROPULSION = ["sail", "both", "oar", "flight"];
export const PART_KINDS = ["gun", "unit", "ram", "fitting"];
export const CRISES = ["cargo", "crew", "panic", "omen", "fire", "hull", "rigging", "trapped", "vip", "misfire", "other"];
/** Crises that strike once, a round later, unless someone deals with them. */
export const ACUTE = ["cargo", "crew", "hull", "vip"];

/** Crew Strength and monthly pay (silver) for each kind of hand. */
export const CREW = {
  seamen: { strength: 0.5, pay: 25 },
  marines: { strength: 1, pay: 40 },
  veterans: { strength: 2, pay: 100 },
  rowers: { strength: 0.5, pay: 25 },
  captives: { strength: 0, pay: 0 },
  passengers: { strength: 0, pay: 0 }
};

/** What each load of supplies holds, weighs in tons and costs in silver. */
export const SUPPLIES = {
  food: { load: 250, tons: 1, cost: 500 },
  water: { load: 50, tons: 1, cost: 0 },
  repair: { load: 5, tons: 1, cost: 200 },
  stores: { load: 30, tons: { small: 1, medium: 2, large: 4 }, cost: { small: 50, medium: 250, large: 1000 } }
};
export const REPAIR_COST = 40;
export const CAREEN_DAYS = 90;
export const REFIT_DAYS = 180;

const bySize = (value, size) => (typeof value === "object" ? value[size] : value);
export const loadCost = (key, size) => bySize(SUPPLIES[key].cost, size);

export function supplyTons(supplies, size) {
  return Object.entries(SUPPLIES).reduce((n, [key, s]) => n + Math.ceil((supplies[key] ?? 0) / s.load) * bySize(s.tons, size), 0);
}

/** Tons a part takes up: a flat number, or a share of the hull's base cargo. */
export function partTons(part, hull) {
  return Math.ceil((part.tons || 0) + (hull.cargo * (part.tonsPercent || 0)) / 100);
}

export function partCost(part, hull) {
  return (part.cost || 0) + (hull.price * (part.costPercent || 0)) / 100;
}

/**
 * A hull with its working fittings.
 * @param {object} hull   base numbers
 * @param {object[]} parts  system data of the weapons and fittings aboard
 */
export function fitOut(hull, parts = []) {
  const fittings = parts.filter(p => p.kind === "fitting" && !p.disabled);
  const total = key => fittings.reduce((n, p) => n + (Number(p.effects?.[key]) || 0), 0);
  const armed = parts.filter(p => p.kind !== "fitting");
  // Rigging that improves Grace can't take it past the fitting's own limit, but never lowers a better hull.
  let { grace } = hull;
  for (const f of fittings) {
    const change = Number(f.effects?.grace) || 0;
    const limit = Number(f.effects?.graceLimit) || 0;
    grace = change > 0 && limit ? Math.max(grace, Math.min(limit, grace + change)) : grace + change;
  }
  return {
    hp: Math.max(1, Math.ceil(hull.hp * (100 + total("hpPercent")) / 100)),
    ac: hull.ac + total("ac"),
    grace,
    sailMiles: hull.miles * (100 + (hull.propulsion === "oar" ? 0 : total("milesPercent"))) / 100,
    cargo: Math.floor(hull.cargo * (100 + total("cargoPercent")) / 100),
    // Space won by a bigger hold takes cargo only, not weapons or fittings.
    fittingSpace: hull.cargo,
    boarding: total("boarding"),
    mounts: total("mounts"),
    partTons: parts.reduce((n, p) => n + partTons(p, hull), 0),
    weaponTons: armed.reduce((n, p) => n + partTons(p, hull), 0),
    gunCrew: armed.reduce((n, p) => n + (p.crew || 0), 0),
    value: hull.price + parts.reduce((n, p) => n + partCost(p, hull), 0)
  };
}

/** Weapons this hull is too small for, allowing one size up for each reinforced mount. */
export function oversized(size, mounts, parts) {
  const over = p => SIZES.indexOf(p.size) - SIZES.indexOf(size);
  const big = parts.filter(p => p.kind !== "fitting" && over(p) > 0);
  const spare = big.filter(p => over(p) === 1);
  const far = big.length - spare.length;
  return far + Math.max(0, spare.length - mounts);
}

/** Heads aboard: everyone eats, but captives and passengers don't work the ship. */
export function headcount(crew, people = 0) {
  const all = Object.keys(CREW).reduce((n, k) => n + (crew[k] || 0), 0) + people;
  return { all, able: all - (crew.captives || 0) - (crew.passengers || 0) - (crew.rowers || 0), rowing: (crew.rowers || 0) + (crew.captives || 0) };
}

export function crewStrength(crew) {
  return Math.ceil(Object.entries(CREW).reduce((n, [k, c]) => n + (crew[k] || 0) * c.strength, 0)) + (crew.extra || 0);
}

export const crewPay = crew => Object.entries(CREW).reduce((n, [k, c]) => n + (crew[k] || 0) * c.pay, 0) + (crew.officerPay || 0);

/** Someone important: hit dice, twice the level for a hero, three times for a Warrior. */
export function personStrength({ type, level = 1, hd = 1, warrior = false }) {
  if (type === "character") return level * (warrior ? 3 : 2);
  return Math.ceil(hd);
}

/** Months of maintenance owed. A missed refit counts as one month until it is paid. */
export function monthsOwed(sinceCareen, sinceRefit) {
  return Math.max(0, Math.ceil((sinceCareen - CAREEN_DAYS) / 30)) + (sinceRefit > REFIT_DAYS ? 1 : 0);
}

export function neglect(months) {
  return { grace: months >= 2 ? -3 : (months === 1 ? -1 : 0), speed: months >= 2 ? 0.5 : 1, failsSail: months >= 3 };
}

/** Too few hands: half the minimum limps along, fewer drifts. */
export function manning(able, minimum) {
  if (able >= minimum) return { grace: 0, speed: 1, adrift: false };
  if (able > 0 && able >= Math.floor(minimum / 2)) return { grace: -2, speed: 0.5, adrift: false };
  return { grace: -2, speed: 0, adrift: true };
}

export const isRowed = (hull, rowing) => hull.propulsion === "oar" || (hull.propulsion === "both" && hull.rowers > 0 && rowing >= hull.rowers);

export function dailyMiles(hull, sailMiles, { byOar, rowing, speed }) {
  const oars = hull.rowers <= rowing;
  let miles = sailMiles;
  if (hull.propulsion === "oar") miles = oars ? sailMiles : 0;
  else if (byOar && hull.propulsion === "both") miles = oars ? hull.oarMiles : 0;
  return Math.floor(miles * speed);
}

/** Penalties from crises under way, counting each of them. */
export function crisisEffects(keys, rowed = false) {
  const count = key => keys.filter(k => k === key).length;
  return {
    check: -2 * count("omen") - count("trapped"),
    rollTwice: !rowed && count("rigging") > 0,
    strength: Math.max(0, 1 - 0.1 * count("trapped")) / 2 ** count("panic")
  };
}

/** Whether a gun or unit reaches, given its longest range. */
export const inRange = (weaponRange, range) => range !== "beyond" && RANGES.indexOf(range) <= RANGES.indexOf(weaponRange);

/** Move the range one step. */
export function shiftRange(range, closer) {
  const i = RANGES.indexOf(range) + (closer ? -1 : 1);
  return RANGES[Math.max(0, Math.min(RANGES.length - 1, i))];
}

export const gunneryHits = (natural, total, ac) => natural === 20 || (natural !== 1 && total >= ac);

/** Dice each side rolls in a boarding action. */
export const boardingDice = strength => Math.ceil(Math.max(0, strength) / 10);

/** Losses on both sides: the difference for the loser, and one for each die the other side rolled. */
export function boardingLosses(a, b) {
  const diff = Math.abs(a.total - b.total);
  const winner = a.total === b.total ? null : (a.total > b.total ? "a" : "b");
  return {
    winner,
    a: Math.max(0, (winner === "b" ? diff : 0) + b.dice - (a.defend || 0)),
    b: Math.max(0, (winner === "a" ? diff : 0) + a.dice - (b.defend || 0))
  };
}

/** Losses fall on the hired crew first; past that, 4 hit points a point among the heroes. */
export function takeCasualties(losses, casualties, hired) {
  const crew = Math.max(0, Math.min(losses, hired - casualties));
  return { casualties: casualties + crew, crew, heroHp: (losses - crew) * 4 };
}

/** Share of the casualties that die, in percent. */
export const fatalPercent = (d10, heal, healer) => Math.max(0, d10 * 5 - 5 * Math.max(0, heal) - (healer ? 10 : 0));

/** Remove this much strength from the crew, spread over every kind of fighting hand. */
export function buryDead(crew, strength) {
  const out = { ...crew };
  const kinds = Object.keys(CREW).filter(k => CREW[k].strength > 0);
  const total = kinds.reduce((n, k) => n + (crew[k] || 0) * CREW[k].strength, 0) + (crew.extra || 0);
  if (total <= 0 || strength <= 0) return { crew: out, dead: 0 };
  const share = Math.min(1, strength / total);
  let dead = 0;
  for (const k of kinds) {
    const lost = Math.min(crew[k] || 0, Math.round((crew[k] || 0) * share));
    out[k] = (crew[k] || 0) - lost;
    dead += lost;
  }
  out.extra = Math.max(0, Math.round((crew.extra || 0) * (1 - share)));
  return { crew: out, dead };
}

/** Hit points a day in port, and what a job of so many points needs. */
export const repairRate = (fix, sail) => Math.max(0, fix) + Math.max(0, sail);

/** Take a share off every load in the hold. */
export function spoilHold(hold, percent) {
  const keep = Math.max(0, 1 - percent / 100);
  return hold.map(h => ({ ...h, tons: Math.round(h.tons * keep * 10) / 10, worth: Math.round(h.worth * keep) })).filter(h => h.tons > 0);
}
