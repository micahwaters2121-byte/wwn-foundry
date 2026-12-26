/** Days at sea and in port: sailing, provisions, upkeep, repairs, wages and the quick way to settle a fight. GM's client only. */
import { REPAIR_COST, SUPPLIES, crewPay, loadCost, partTons, repairRate, spoilHold } from "../rules/ships.mjs";
import {
  F, L, bestAboard, bestLevel, checkMorale, describeCheck, esc, partsOf, pickRandom, postShipCard, shipCheck, shipResult, shipState
} from "./common.mjs";
import { harmShip } from "./battle.mjs";
import { advance } from "../time/clock.mjs";
import { addStrain } from "../time/travel.mjs";
import { privation } from "../rules/travel.mjs";

const roll = async (formula, data) => new Roll(formula, data).evaluate();
const money = n => Math.round(n).toLocaleString(game.i18n.lang ?? "en");

/** Take what everyone aboard eats and drinks. Returns the kinds that ran short. */
async function eat(ship, days, keys = ["food", "water"]) {
  const need = shipState(ship).heads.all * days;
  const short = keys.filter(k => ship.system.supplies[k] < need);
  await ship.update(Object.fromEntries(keys.map(k => [`system.supplies.${k}`, Math.max(0, ship.system.supplies[k] - need)])));
  return short;
}

/** People of note go short only once the crew has, and suffer for it as they would on land. */
async function heroesGoShort(ship, before, lines) {
  const { all } = shipState(ship).heads;
  const people = ship.system.people;
  if (!people.length) return;
  const goes = (key, i) => i >= people.length - Math.max(0, all - before[key] - (all - people.length));
  const roster = ship.system.toObject().roster;
  for (const [i, person] of people.entries()) {
    const entry = roster.find(r => r.uuid === person.uuid);
    const p = privation({ food: entry.food ?? 0, water: entry.water ?? 0 }, { hungry: goes("food", i), thirsty: goes("water", i) });
    Object.assign(entry, { food: p.food, water: p.water });
    if (!p.strain || person.type !== "character") continue;
    lines.push(F("WWN.Ship.log.strain", { name: esc(person.name), strain: p.strain }));
    await addStrain(person, p.strain, lines);
  }
  await ship.update({ "system.roster": roster });
}

/** Wounded crew are back on duty after a day. */
const recovery = ship => (ship.system.casualties ? { "system.casualties": 0 } : {});

/* ---------- At sea ---------- */

/** What a rolled event asks of the crew, when the table says so. */
async function resolveEvent(ship, event, rolls) {
  const spec = event.flags.shipEvent;
  if (!spec) return [];
  const lines = [];
  if (spec.effect === "encounter") {
    const met = await shipResult("encounters");
    if (met?.roll) rolls.push(met.roll);
    return met ? [esc(met.name)] : [];
  }
  if (spec.effect === "lost") {
    const r = await roll("1d4");
    rolls.push(r);
    // With no destination there is no distance to add to.
    if (!ship.system.voyage.distance) return [F("WWN.Ship.log.offCourseLost", { miles: r.total * 50 })];
    await ship.update({ "system.voyage.distance": ship.system.voyage.distance + r.total * 50 });
    return [F("WWN.Ship.log.offCourse", { miles: r.total * 50 })];
  }
  if (spec.effect === "fitting") {
    const part = pickRandom(partsOf(ship).filter(p => p.system.kind !== "unit" && !p.system.disabled));
    await part?.update({ "system.disabled": true });
    return [part ? F("WWN.Ship.log.gunOut", { gun: esc(part.name) }) : L("WWN.Ship.log.noGuns")];
  }
  if (!spec.skill) return [];
  const check = await shipCheck(ship, {
    actor: bestAboard(ship, spec.attributes, [spec.skill]), attributes: spec.attributes, skills: [spec.skill], handling: spec.effect === "hull"
  });
  rolls.push(...check.rolls);
  lines.push(describeCheck(check));
  // A crew that can't sail at all misses by the most a roll could.
  const missed = Math.max(0, spec.difficulty - (Number.isFinite(check.total) ? check.total : 0));
  if (!missed) return [...lines, L("WWN.Roll.success")];
  if (spec.effect === "hull") lines.push(...(await harmShip(ship, { hull: missed })).lines);
  if (spec.effect === "provisions") {
    const keep = Math.max(0, 1 - missed / 10);
    await ship.update(Object.fromEntries(["food", "water"].map(k => [`system.supplies.${k}`, Math.floor(ship.system.supplies[k] * keep)])));
    lines.push(F("WWN.Ship.log.fouled", { percent: Math.min(100, missed * 10) }));
  }
  if (spec.effect === "cargo") {
    await ship.update({ "system.hold": spoilHold(ship.system.toObject().hold, missed * 5) });
    lines.push(F("WWN.Ship.log.cargoLost", { ship: esc(ship.name), percent: Math.min(100, missed * 5) }));
  }
  if (spec.effect === "sickness") {
    const share = await roll("1d4");
    const days = await roll("3d6");
    rolls.push(share, days);
    lines.push(F("WWN.Ship.log.sick", { percent: share.total * 10, days: days.total }));
  }
  return lines;
}

/** One day under way. */
export async function sailDay(ship) {
  if (ship.system.battle.active) return { error: L("WWN.Ship.warn.inBattle") };
  const { voyage } = ship.system;
  const state = shipState(ship);
  const rolls = [];
  const lines = [];
  const chance = await roll(voyage.quiet ? "1d12" : "1d10");
  rolls.push(chance);
  if (chance.total === 1) {
    const event = await shipResult("events");
    if (event) {
      if (event.roll) rolls.push(event.roll);
      lines.push(esc(event.name), ...await resolveEvent(ship, event, rolls));
    } else lines.push(L("WWN.Ship.log.event"));
  } else lines.push(L("WWN.Ship.log.quietDay"));

  const before = { food: ship.system.supplies.food, water: ship.system.supplies.water };
  const short = await eat(ship, 1);
  await heroesGoShort(ship, before, lines);
  if (short.length) {
    lines.push(F("WWN.Ship.log.short", { what: short.map(k => L(`WWN.Ship.supply.${k}`)).join(", ") }));
    const morale = await checkMorale(ship, L("WWN.Ship.log.reason.hungry"));
    rolls.push(morale.roll);
    lines.push(morale.line);
    if (!morale.holds) {
      await ship.update({ "system.voyage.unrest": ship.system.voyage.unrest + 1 });
      lines.push(L(ship.system.voyage.unrest >= 2 ? "WWN.Ship.log.mutiny" : "WWN.Ship.log.truculent"));
    }
  }
  if (!state.miles) lines.push(L("WWN.Ship.log.becalmed"));
  const miles = ship.system.voyage.miles + state.miles;
  const { distance, destination } = ship.system.voyage;
  const arrived = distance > 0 && miles >= distance;
  await ship.update({
    "system.voyage.miles": distance ? Math.min(miles, distance) : miles,
    "system.voyage.careened": ship.system.voyage.careened + 1, "system.voyage.refitted": ship.system.voyage.refitted + 1,
    "system.supplies.stores": Math.max(0, ship.system.supplies.stores - 1), ...recovery(ship)
  });
  lines.push(arrived ? F("WWN.Ship.log.arrived", { place: esc(destination || L("WWN.Ship.destination")) })
    : F("WWN.Ship.log.sailed", { miles: state.miles, left: distance ? F("WWN.Ship.log.left", { miles: Math.max(0, distance - miles) }) : "" }));
  await advance({ days: 1 }, { reason: "sail" });
  await postShipCard(ship, L("WWN.Ship.dayAtSea"), lines, { rolls });
  return {};
}

/* ---------- In port ---------- */

/** What a refit costs: a tenth of the ship and everything on her. */
export const refitCost = ship => Math.ceil(ship.system.fit.value / 10);

/** Points of work waiting: hull damage, and a point a ton for broken gear. */
export function repairsNeeded(ship) {
  const broken = partsOf(ship).filter(p => p.system.disabled).map(p => ({ part: p, points: Math.max(1, partTons(p.system, ship.system.hull)) }));
  return { hull: ship.system.hp.max - ship.system.hp.value, broken };
}

/**
 * Time in port.
 * @param {object} opts
 * @param {number} opts.days
 * @param {"rest"|"repair"|"careen"|"refit"} opts.job
 * @param {boolean} [opts.buy]      buy missing repair supplies
 * @param {boolean} [opts.fresh]    buy fresh food ashore rather than eat the ship's
 * @param {boolean} [opts.gearFirst] mend weapons and fittings before the hull
 */
export async function portDays(ship, { days = 7, job = "rest", buy = true, fresh = true, gearFirst = false }) {
  if (ship.system.battle.active) return { error: L("WWN.Ship.warn.inBattle") };
  if (["careen", "refit"].includes(job)) days = 7;
  if (days < 1) return {};
  const lines = [];
  let cost = 0;
  const heads = shipState(ship).heads.all;
  if (fresh) cost += heads * days;
  if (job === "refit") cost += refitCost(ship);
  const change = {};
  const mended = [];
  if (job === "repair") {
    const needs = repairsNeeded(ship);
    let work = days * repairRate(bestLevel(ship, "Craft"), bestLevel(ship, "Sail"));
    let used = 0;
    let supplies = ship.system.supplies.repair;
    const spare = ship.system.funds - cost;
    // A job goes ahead only as far as the time, supplies and silver allow.
    const afford = () => Math.min(work - used, supplies + (buy ? Math.max(0, Math.floor(spare / REPAIR_COST)) : 0) - used);
    const mendGear = () => {
      for (const { part, points } of needs.broken) if (points <= afford()) {
        used += points;
        mended.push(part);
      }
    };
    if (gearFirst) mendGear();
    const hull = Math.max(0, Math.min(needs.hull, afford()));
    used += hull;
    if (!gearFirst) mendGear();
    const fromStore = Math.min(supplies, used);
    supplies -= fromStore;
    cost += (used - fromStore) * REPAIR_COST;
    change["system.supplies.repair"] = supplies;
    change["system.hp.value"] = ship.system.hp.value + hull;
    lines.push(F("WWN.Ship.log.portRepair", { hull, gear: mended.length ? mended.map(p => esc(p.name)).join(", ") : L("WWN.Ship.none") }));
  }
  if (cost > ship.system.funds) return { error: F("WWN.Ship.warn.funds", { cost: money(cost) }) };
  for (const part of mended) await part.update({ "system.disabled": false });
  if (!fresh) {
    const short = await eat(ship, days, ["food"]);
    if (short.length) lines.push(F("WWN.Ship.log.short", { what: L("WWN.Ship.supply.food") }));
  }
  const { careened, refitted } = ship.system.voyage;
  Object.assign(change, {
    "system.funds": ship.system.funds - cost, "system.voyage.unrest": 0,
    "system.voyage.careened": job === "careen" ? 0 : careened + days, "system.voyage.refitted": job === "refit" ? 0 : refitted + days,
    // Everyone eats and drinks ashore.
    "system.roster": ship.system.toObject().roster.map(r => ({ ...r, food: 0, water: 0 })),
    ...recovery(ship)
  });
  await ship.update(change);
  if (["careen", "refit"].includes(job)) lines.push(L(`WWN.Ship.log.${job}`));
  lines.push(F("WWN.Ship.log.port", { days }), F("WWN.Ship.log.paid", { cost: money(cost), left: money(ship.system.funds) }));
  await advance({ days }, { reason: "port" });
  await postShipCard(ship, L("WWN.Ship.inPort"), lines);
  return {};
}

/** Buy one load of supplies from the ship's chest. */
export async function buySupply(ship, key) {
  const { load } = SUPPLIES[key];
  const cost = loadCost(key, ship.system.hull.size);
  if (cost > ship.system.funds) return { error: F("WWN.Ship.warn.funds", { cost: money(cost) }) };
  await ship.update({ [`system.supplies.${key}`]: ship.system.supplies[key] + load, "system.funds": ship.system.funds - cost });
  return {};
}

/** Pay the crew for a month, or half of it as an advance. */
export async function payCrew(ship, { half = false } = {}) {
  const cost = Math.ceil(crewPay(ship.system.crew) * (half ? 0.5 : 1));
  if (!cost) return { error: L("WWN.Ship.warn.noCrew") };
  if (cost > ship.system.funds) return { error: F("WWN.Ship.warn.funds", { cost: money(cost) }) };
  await ship.update({ "system.funds": ship.system.funds - cost });
  await postShipCard(ship, L("WWN.Ship.payCrew"), [F("WWN.Ship.log.paid", { cost: money(cost), left: money(ship.system.funds) })]);
  return {};
}

/* ---------- Quick fights ---------- */

/** Settle a sea fight with one 2d6 roll; twice, keeping the better, when only running. */
export async function quickFight(ship, { odds = 0, intact = false, fleeing = false }) {
  const mod = odds - (intact ? 1 : 0);
  const rolls = [await roll("2d6 + @mod", { mod })];
  if (fleeing) rolls.push(await roll("2d6 + @mod", { mod }));
  const total = Math.max(...rolls.map(r => r.total));
  const found = await shipResult("quick", total);
  if (!found) return { error: L("WWN.Ship.warn.noTable") };
  await postShipCard(ship, L("WWN.Ship.quick.title"), [
    F("WWN.Ship.quick.total", { total }), esc(found.name), fleeing ? L("WWN.Ship.quick.fleeOnly") : ""
  ], { rolls });
  return {};
}
