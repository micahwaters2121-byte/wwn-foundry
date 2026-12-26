/**
 * Runs overland travel for a party: moving, foraging and scouting by day, and
 * camping by night. Encounter checks are rolled in secret; when one comes up
 * the clock stops at that hour, and pressing the same button again carries on.
 */
import { HOUR, dayLength } from "../rules/calendar.mjs";
import {
  consume, dailyNeeds, forageDifficulty, forageYield, FORAGE_SPOILS, HALF_DAY, pace, porterCount, privation, roundMiles, TERRAINS, thirstyPeople
} from "../rules/travel.mjs";
import { skillCheckSucceeds } from "../rules/checks.mjs";
import { weatherEffects } from "../rules/weather.mjs";
import { advance, calendar, campSeconds, clockText, now, passNight, saveSetting, today } from "./clock.mjs";
import { esc, F, L, postTimeCard } from "./chat.mjs";
import { encounterCheck, regionById } from "./regions.mjs";
import { weatherNow } from "./weather.mjs";
import { bestPair } from "../ship/common.mjs";

const RATIONS = /\brations?\b/i;
const FIREWOOD = /\bfirewood\b/i;
const WATERSKIN = /\bwaterskin/i;
const DEFAULT_DANGER = 8;

/** Everything about where the party is that travel depends on. */
export function conditions(party) {
  const t = party.system.travel;
  const effects = weatherEffects(weatherNow());
  const foul = t.foul === "auto" ? effects.foul : t.foul === "yes";
  const barren = !!TERRAINS[t.terrain]?.barren;
  const free = t.resources === "auto" ? !barren : t.resources === "free";
  const region = regionById(t.region);
  return {
    region, foul, free, barren,
    harsh: effects.harsh, hot: effects.hot,
    danger: Number(region?.danger ?? DEFAULT_DANGER),
    mph: pace({ terrain: t.terrain, road: t.road, foul, deepSnow: t.deepSnow }),
    hoursLeft: Math.max(0, t.hours - t.used)
  };
}

export function peopleCount(party) {
  const s = party.system;
  return s.people.length + s.followers + porterCount(s.carriers);
}

export function needsOf(party) {
  const { free, hot } = conditions(party);
  return dailyNeeds({ people: peopleCount(party), carriers: party.system.carriers, freeWater: free, freeFuel: free, grazing: free, hot });
}

const randomInt = max => 1 + Math.floor(Math.random() * max);

/** Roll the check for a stretch of hours; on an encounter, say which hour it interrupts. Night encounters come in the last twelve. */
async function checkDuring(party, hours, { night = false } = {}) {
  const { danger, region } = conditions(party);
  const span = night ? Math.min(12, hours) : hours;
  const at = Math.floor(hours - span) + Math.min(span, randomInt(Math.max(1, Math.ceil(span) - 1)));
  const hit = await encounterCheck({
    die: danger, actor: party,
    table: (night && region?.nightTable) || region?.dayTable || "",
    title: L(night ? "WWN.Encounter.night" : "WWN.Encounter.day"),
    when: F("WWN.Encounter.after", { hours: at }),
    outdoors: true
  });
  return hit ? at : null;
}

/** Spend the day on the chosen activity, for as many of its hours as are left. */
export async function spendDay(party) {
  const t = party.system.travel;
  if (t.activity === "forageHalf" || t.activity === "forageFull") return forage(party, t.activity === "forageFull");
  const { hoursLeft, mph, region } = conditions(party);
  if (!hoursLeft) return ui.notifications.warn(L("WWN.Travel.dayDone"));

  let hours = hoursLeft;
  const moving = t.activity === "travel";
  const togo = moving && t.distance > 0 ? Math.max(0, t.distance - t.miles) : null;
  if (togo === 0) return ui.notifications.info(F("WWN.Travel.alreadyThere", { place: t.destination || L("WWN.Travel.destination") }));
  if (togo !== null && mph > 0) hours = Math.min(hours, togo / mph);

  const interrupted = t.dayChecked ? null : await checkDuring(party, hours);
  if (interrupted !== null) hours = Math.min(hours, interrupted);

  const update = { "system.travel.used": roundMiles(t.used + hours), "system.travel.dayChecked": true };
  const lines = [];
  const terrain = L(`WWN.Terrain.${t.terrain}`);
  if (moving) {
    const arrived = togo !== null && mph > 0 && hours >= togo / mph;
    const miles = arrived ? togo : hours * mph;
    update["system.travel.miles"] = arrived ? t.distance : Math.round((t.miles + miles) * 100) / 100;
    update["system.travel.streak"] = 0;
    update["system.travel.foraged"] = false;
    lines.push(F("WWN.Travel.moved", { miles: roundMiles(miles), hours: roundMiles(hours), terrain: terrain.toLowerCase() }));
    if (arrived) lines.push(F("WWN.Travel.arrived", { place: esc(t.destination) || L("WWN.Travel.destination").toLowerCase() }));
    else if (togo !== null) lines.push(F("WWN.Travel.togo", { miles: roundMiles(togo - miles), place: esc(t.destination) || L("WWN.Travel.destination").toLowerCase() }));
  } else if (t.activity === "scout") {
    const needed = TERRAINS[t.terrain].scoutDays * t.hours;
    const done = t.scouted + hours;
    const finished = done >= needed;
    update["system.travel.scouted"] = finished ? 0 : roundMiles(done);
    lines.push(finished ? L("WWN.Travel.scoutDone") : F("WWN.Travel.scoutProgress", { done: roundMiles(done), needed: roundMiles(needed) }));
  } else lines.push(F("WWN.Travel.held", { hours: roundMiles(hours) }));

  await party.update(update);
  await advance({ hours }, { reason: "travel" });
  if (interrupted !== null) lines.push(L("WWN.Travel.stopped"));
  return postTimeCard({ title: esc(region?.name ?? party.name), lines, actor: party });
}

const surviveLevel = actor => actor.items.find(i => i.type === "skill" && i.name.toLowerCase() === "survive")?.system.level ?? -1;

async function forage(party, fullDay) {
  const t = party.system.travel;
  const length = fullDay ? 2 * HALF_DAY : HALF_DAY;
  const { hoursLeft } = conditions(party);
  if (hoursLeft < length) return ui.notifications.warn(L("WWN.Travel.noTimeToForage"));
  const difficulty = forageDifficulty({ terrain: t.terrain, fullDay, streak: t.streak });
  if (difficulty === null) return ui.notifications.warn(L("WWN.Travel.nothingToForage"));
  const foragers = party.system.people.map(m => m.actor).filter(a => a.type === "character");
  if (!foragers.length) return ui.notifications.warn(L("WWN.Party.empty"));

  await checkDuring(party, length);
  const [{ actor: lead, pair }] = foragers.map(actor => ({ actor, pair: bestPair(actor, ["wis"], ["Survive"]) }))
    .sort((a, b) => b.pair.bonus - a.pair.bonus || b.pair.dice.localeCompare(a.pair.dice));
  const roll = await new Roll(`${pair.dice} + @bonus`, { bonus: pair.bonus }).evaluate();
  const rolls = [roll];
  const lines = [F("WWN.Travel.forageRoll", { name: esc(lead.name), total: roll.total, difficulty })];
  const supplies = party.system.toObject().supplies;
  if (skillCheckSucceeds(roll.total, difficulty)) {
    const die = await new Roll("1d6").evaluate();
    rolls.push(die);
    const units = forageYield(die.total, foragers.map(surviveLevel), { native: t.native });
    if (t.forageInto === "food") supplies.fresh.push({ units, days: FORAGE_SPOILS });
    else supplies[t.forageInto] += units;
    lines.push(F("WWN.Travel.foraged", { units, kind: L(`WWN.Supply.${t.forageInto}`).toLowerCase() }));
  } else lines.push(L("WWN.Travel.foragedNothing"));

  await party.update({
    "system.supplies": supplies,
    "system.travel.used": t.used + length,
    "system.travel.foraged": true,
    // A full day's foraging replaces the day's travel check.
    ...(fullDay ? { "system.travel.dayChecked": true } : {})
  });
  await advance({ hours: length }, { reason: "forage" });
  return postTimeCard({ title: L("WWN.Travel.forageTitle"), lines, actor: party, rolls });
}

/** Smoke or dry foraged food so that it keeps: half a day and one night's fuel. */
export async function preserveForage(party) {
  const { free, hoursLeft } = conditions(party);
  const supplies = party.system.toObject().supplies;
  const units = supplies.fresh.reduce((n, f) => n + f.units, 0);
  if (!units) return;
  if (hoursLeft < HALF_DAY) return ui.notifications.warn(L("WWN.Travel.noTimeToForage"));
  if (!free && supplies.fuel < 1) return ui.notifications.warn(L("WWN.Travel.noFuel"));
  if (!free) supplies.fuel -= 1;
  supplies.food += units;
  supplies.fresh = [];
  await party.update({ "system.supplies": supplies, "system.travel.used": party.system.travel.used + HALF_DAY });
  await advance({ hours: HALF_DAY }, { reason: "forage" });
  return postTimeCard({ title: L("WWN.Travel.preserve"), lines: [F("WWN.Travel.preserved", { units })], actor: party });
}

/** Items in members' packs that hold shared supplies. */
function packed(party, pattern) {
  return party.system.people.flatMap(({ actor }) => actor.items.filter(i => i.system.isPhysical && pattern.test(i.name)));
}

/** How much an item holds in all. Rations sold by the week feed one person for seven days. */
function perItem(item) {
  if (!RATIONS.test(item.name) || !/week/i.test(item.name)) return 1;
  return 7 * Number(item.name.match(/(\d+)\s*weeks?/i)?.[1] ?? 1);
}

/** Kits sold with rations inside keep their other contents, so they are marked as opened, not used up. */
const isKit = item => /\band\b|[&+]/i.test(item.name);
const stock = item => (isKit(item) ? (item.getFlag("wwn-auto", "suppliesTaken") ? 0 : 1) : (item.system.quantity ?? 0));

export function carriedSupplies(party) {
  const total = pattern => packed(party, pattern).reduce((n, i) => n + stock(i) * perItem(i), 0);
  return { food: total(RATIONS), fuel: total(FIREWOOD), waterskins: packed(party, WATERSKIN).reduce((n, i) => n + (i.system.quantity ?? 0), 0) };
}

/** Open packs until the shared pool covers `amount`; returns the new pool and who gave what. */
async function openPacks(party, pattern, pool, amount) {
  const opened = [];
  for (const item of packed(party, pattern)) {
    while (pool < amount && stock(item) > 0) {
      if (isKit(item)) await item.setFlag("wwn-auto", "suppliesTaken", true);
      else await item.update({ "system.quantity": item.system.quantity - 1 });
      pool += perItem(item);
      opened.push(F("WWN.Travel.opened", { name: esc(item.actor.name), item: esc(item.name) }));
    }
    if (pool >= amount) break;
  }
  return { pool, opened };
}

export async function fillWaterskins(party) {
  const { free } = conditions(party);
  if (!free) return ui.notifications.warn(L("WWN.Travel.noWaterHere"));
  const { waterskins } = carriedSupplies(party);
  if (!waterskins) return ui.notifications.warn(L("WWN.Travel.noWaterskins"));
  return party.update({ "system.supplies.water": Math.max(party.system.supplies.water, waterskins) });
}

/**
 * Apply nights of good rest to characters and tell the rest of the system.
 * @returns {Promise<string[]>} a line per character who recovered something
 */
async function restCharacters(actors, nights = 1) {
  const lines = [];
  for (const actor of actors.filter(a => a.type === "character")) {
    const before = { hp: actor.system.hp.value, strain: actor.system.strain.value };
    await actor.rest({ silent: true, nights });
    const { hp, strain } = actor.system;
    if (hp.value !== before.hp || strain.value !== before.strain) {
      lines.push(F("WWN.Travel.recovered", { name: esc(actor.name), hp: hp.value, max: hp.max, strain: strain.value }));
    }
  }
  return lines;
}

/** Each day of foraging makes the next one in the same hex harder. */
const nextDay = t => (t.foraged ? { "system.travel.streak": t.streak + 1, "system.travel.foraged": false } : {});

/** Make camp: the night's check, a day's supplies, privation, rest, and on to morning. */
export async function makeCamp(party) {
  // After a night encounter the party sleeps on until morning rather than starting a fresh eight hours.
  const resumed = party.system.travel.nightChecked;
  const t = party.system.travel;
  if (!resumed) {
    const hours = campSeconds() / HOUR;
    const at = await checkDuring(party, hours, { night: true });
    await party.update({ "system.travel.nightChecked": true });
    if (at !== null) {
      await advance({ hours: at }, { reason: "camp" });
      return postTimeCard({ title: L("WWN.Travel.camp"), lines: [F("WWN.Travel.woken", { time: clockText() })], actor: party });
    }
  }

  const { free, harsh, hot } = conditions(party);
  const people = party.system.people;
  const headcount = peopleCount(party);
  const needs = needsOf(party);
  const lines = [];

  // Top up from packs, then eat, drink and burn.
  const supplies = party.system.toObject().supplies;
  const freshFood = supplies.fresh.reduce((n, f) => n + f.units, 0);
  const food = await openPacks(party, RATIONS, supplies.food, Math.max(0, needs.food - freshFood));
  const fuel = await openPacks(party, FIREWOOD, supplies.fuel, needs.fuel);
  supplies.food = food.pool;
  supplies.fuel = fuel.pool;
  lines.push(...food.opened, ...fuel.opened);
  const result = consume(supplies, needs);
  lines.push(F("WWN.Travel.ate", { food: needs.food - result.short.food }));
  if (result.spoiled) lines.push(F("WWN.Travel.spoiled", { units: result.spoiled }));
  if (result.short.fodder) lines.push(L("WWN.Travel.beastsHungry"));

  // Shortfalls fall on followers and porters first, then on members from the bottom of the list.
  const extras = headcount - people.length;
  const thirst = thirstyPeople(result.short, needs, headcount, hot);
  if (result.short.water && !thirst) lines.push(L("WWN.Travel.beastsThirsty"));
  const goes = (short, i) => i >= people.length - Math.max(0, short - extras);
  const cold = !t.shelter || (result.short.fuel > 0 && !free);
  const members = party.system.toObject().members;
  const rested = [];
  for (const [i, person] of people.entries()) {
    const state = { hungry: goes(result.short.food, i), thirsty: goes(thirst, i), cold, harsh };
    const p = privation(person, state);
    Object.assign(members[person.index], { food: p.food, water: p.water });
    if (p.rested) { rested.push(person.actor); continue; }
    const why = ["hungry", "thirsty", "cold"].filter(k => state[k]).map(k => L(`WWN.Travel.${k}`).toLowerCase()).join(", ");
    lines.push(F("WWN.Travel.suffers", { name: esc(person.actor.name), why, strain: p.strain }));
    if (p.strain && person.actor.type === "character") await addStrain(person.actor, p.strain, lines);
  }
  if (Math.min(extras, Math.max(result.short.food, thirst)) > 0) lines.push(L("WWN.Travel.followersSuffer"));

  await party.update({
    "system.supplies": result.supplies, "system.members": members,
    "system.travel.used": 0, "system.travel.dayChecked": false, "system.travel.nightChecked": false, ...nextDay(t)
  });
  await advance(campSeconds(now(), { resumed }), { reason: "camp" });
  await saveSetting("lastRest", now());
  lines.push(...await restCharacters(rested));
  lines.push(F("WWN.Travel.morning", { time: clockText(today()) }));
  return postTimeCard({ title: L("WWN.Travel.camp"), lines, actor: party });
}

/**
 * Rest for the night: the only rest that moves the calendar. Every player
 * character in the party takes a night's rest and the clock runs on to morning.
 */
export async function restForNight(party) {
  if (!(await passNight())) return ui.notifications.warn(L("WWN.Rest.alreadyRested"));
  if (party.system.travel.foraged) await party.update(nextDay(party.system.travel));
  const characters = party.system.people.map(p => p.actor).filter(a => a.type === "character");
  const players = characters.filter(a => a.hasPlayerOwner);
  const lines = await restCharacters(players);
  if (players.length && !lines.length) lines.push(L("WWN.Rest.nothingToRecover"));
  const skipped = characters.filter(a => !a.hasPlayerOwner).map(a => esc(a.name));
  if (skipped.length) lines.push(F("WWN.Rest.skipped", { names: skipped.join(", ") }));
  lines.push(F("WWN.Travel.morning", { time: clockText(today()) }));
  return postTimeCard({ title: L("WWN.Rest.night"), lines, actor: party });
}

/** Strain past the maximum forces a Physical save to survive until dawn. */
export async function addStrain(actor, amount, lines) {
  const { value, max } = actor.system.strain;
  await actor.update({ "system.strain.value": Math.min(max, value + amount) });
  if (value + amount > max) {
    lines.push(F("WWN.Travel.collapse", { name: esc(actor.name) }));
    await actor.rollSave("physical");
  }
}

/** Downtime: days pass in safety, with no supplies used and no encounter checks. */
export async function downtime(party, days, { rest = true } = {}) {
  if (!(days > 0)) return null;
  await advance(days * dayLength(calendar()), { reason: "downtime" });
  const lines = [F("WWN.Downtime.passed", { days })];
  if (party) {
    await party.update({
      "system.travel.used": 0, "system.travel.dayChecked": false, "system.travel.nightChecked": false, "system.travel.streak": 0, "system.travel.foraged": false,
      ...(rest ? { "system.members": party.system.toObject().members.map(m => ({ ...m, food: 0, water: 0 })) } : {})
    });
    if (rest) lines.push(...await restCharacters(party.system.people.map(p => p.actor), days));
  }
  return postTimeCard({ title: L("WWN.Downtime.title"), lines, actor: party });
}
