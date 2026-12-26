import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { addActor, chat, dice, settle, useStrings, warnings } from "./fake-world.mjs";

useStrings({ ...JSON.parse(readFileSync("lang/en.json", "utf8")), ...JSON.parse(readFileSync("lang/en-time.json", "utf8")) });
const { registerClock, advance, calendar, passNight, setDate, today } = await import("../module/time/clock.mjs");
const { registerWeather, weatherNow, setWeather } = await import("../module/time/weather.mjs");
const { registerLights, lightChoices, lightSource, lightsOf, toggleLight } = await import("../module/time/lights.mjs");
const { PartyData } = await import("../module/time/party-data.mjs");
const { CharacterData } = await import("../module/data/actor-character.mjs");
const { WwnActor } = await import("../module/documents/actor.mjs");
const travel = await import("../module/time/travel.mjs");
const { dungeon, enterSite, takeTurns, undoTurn, updateDungeon } = await import("../module/time/dungeon.mjs");
const { addRegion, updateRegion } = await import("../module/time/regions.mjs");
const { monthsFromText, monthsToText } = await import("../module/time/calendar-app.mjs");

Object.assign(CONFIG.Actor.dataModels, { party: PartyData, character: CharacterData });
CONFIG.Actor.documentClass = WwnActor;
CONFIG.WWN = (await import("../module/config.mjs")).WWN;
(await import("../module/character/gritty.mjs")).registerGrittyRules();
registerClock();
registerWeather();
registerLights();
const passed = [];
Hooks.on("wwn.timePassed", e => passed.push(e));

const HOUR = 3600;
const gear = (name, quantity = 1) => ({ type: "gear", name, system: { quantity } });
const hero = (name, items = [], system = {}) => addActor({ type: "character", name, items, system: { hp: { value: 3, max: 10 }, level: 2, strain: { value: 2 }, ...system } });
const text = () => chat.map(c => c.content).join("\n");

/** A party in fair weather at 8 in the morning, in a region with a known danger. */
async function setUp(members, system = {}) {
  await setDate({ year: 1000, month: 5, day: 1, hour: 8 });
  await settle();
  await setWeather(today().dayIndex, { key: "clear", temp: 70 });
  const region = await addRegion();
  await updateRegion(region.id, { name: "The Vale", danger: 8 });
  const party = addActor({
    type: "party", name: "Party",
    system: { ...system, members: members.map(m => ({ uuid: m.uuid })), travel: { region: region.id, ...system.travel } }
  });
  return party;
}

beforeEach(async () => {
  game.actors.length = 0;
  game.tables.length = 0;
  for (const list of [chat, dice, warnings, passed]) list.length = 0;
  await game.settings.set("wwn-auto", "dungeon", {});
  await game.settings.set("wwn-auto", "lastRest", null);
});

describe("the clock", () => {
  it("announces time passing, but not date corrections", async () => {
    await setDate({ year: 1482, month: 0, day: 31, hour: 23 });
    expect(passed).toHaveLength(0);
    await advance({ hours: 2 }, { reason: "test" });
    expect(passed[0]).toMatchObject({ seconds: 2 * HOUR, days: 1, reason: "test" });
    expect(today()).toMatchObject({ year: 1482, month: 1, day: 1, hour: 1 });
  });

  it("agrees with Foundry's own calendar both ways", async () => {
    await setDate({ year: 2026, month: 11, day: 22, hour: 13, minute: 5 });
    const parts = game.time.calendar.timeToComponents(game.time.worldTime);
    expect(parts).toMatchObject({ year: 2025, month: 11, dayOfMonth: 21, hour: 13, minute: 5 });
    expect(game.time.calendar.componentsToTime(parts)).toBe(game.time.worldTime);
    expect(game.time.calendar.componentsToTime({ day: 1, hour: 2 })).toBe(26 * HOUR);
  });

  it("passes one night however many characters rest", async () => {
    await setDate({ year: 1000, month: 5, day: 1, hour: 21 });
    expect(await passNight()).toBe(true);
    expect(await passNight()).toBe(false);
    expect(today()).toMatchObject({ day: 2, hour: 6 });
    await advance({ hours: 15 });
    expect(await passNight()).toBe(true);
    expect(today().day).toBe(3);
  });

  it("rolls weather for each new day", async () => {
    await setDate({ year: 1200, month: 0, day: 1 });
    await settle();
    await advance({ days: 3 });
    await settle();
    expect(weatherNow()).toHaveProperty("key");
  });

  it("falls back to Gregorian when the custom calendar is broken", async () => {
    await game.settings.set("wwn-auto", "customCalendar", { name: "x", months: [] });
    await game.settings.set("wwn-auto", "calendarId", "custom");
    expect(calendar().id).toBe("gregorian");
    await game.settings.set("wwn-auto", "calendarId", "gregorian");
  });

  it("reads and writes months as text", () => {
    const months = [{ name: "Long Night", days: 30, leapDays: 31 }, { name: "Thaw", days: 28, leapDays: 28 }];
    expect(monthsToText(months)).toBe("Long Night, 30/31\nThaw, 28");
    expect(monthsFromText(monthsToText(months))).toEqual(months);
    expect(monthsFromText("Nonsense")[0].days).toBe(0);
  });
});

describe("travel", () => {
  it("covers a day's miles and moves the clock", async () => {
    const party = await setUp([hero("Ana")], { travel: { distance: 50, destination: "Keep" } });
    dice.push(5);
    await travel.spendDay(party);
    expect(party.system.travel).toMatchObject({ miles: 30, used: 10, dayChecked: true });
    expect(today().hour).toBe(18);
    expect(chat[0].whisper).toEqual(["gm"]);
    expect(chat[1].whisper).toBeUndefined();
    await travel.spendDay(party);
    expect(warnings).toHaveLength(1);
  });

  it("stops for an encounter, then carries on without a second check", async () => {
    const party = await setUp([hero("Ana")]);
    dice.push(1);
    await travel.spendDay(party);
    const { used } = party.system.travel;
    expect(used).toBeGreaterThan(0);
    expect(used).toBeLessThan(10);
    await travel.spendDay(party);
    expect(party.system.travel).toMatchObject({ used: 10, miles: 30 });
    expect(chat.filter(c => c.whisper)).toHaveLength(1);
  });

  it("stops on arrival", async () => {
    const party = await setUp([hero("Ana")], { travel: { distance: 6, destination: "Inn" } });
    dice.push(8);
    await travel.spendDay(party);
    expect(party.system.travel).toMatchObject({ miles: 6, used: 2 });
    expect(text()).toContain("Arrived: Inn");
  });

  it("draws the region's encounter table", async () => {
    const party = await setUp([hero("Ana")]);
    const table = { uuid: "RollTable.t", name: "Vale", draw: async () => ({ results: [{ description: "Six wolves" }] }) };
    game.tables.push(table);
    await updateRegion(party.system.travel.region, { dayTable: table.uuid });
    dice.push(1);
    await travel.spendDay(party);
    expect(text()).toContain("Six wolves");
    expect(text()).toContain("longest range");
  });

  it("camps: opens rations from packs, feeds everyone and rests them", async () => {
    const ana = hero("Ana", [gear("Rations, one week")]);
    const party = await setUp([ana, hero("Bo")], { travel: { used: 10 } });
    dice.push(4);
    await travel.makeCamp(party);
    expect(ana.items[0].system.quantity).toBe(0);
    expect(party.system.supplies.food).toBe(5);
    expect(ana.system.hp.value).toBe(5);
    expect(ana.system.strain.value).toBe(1);
    expect(party.system.travel).toMatchObject({ used: 0, dayChecked: false, nightChecked: false });
    expect(today()).toMatchObject({ day: 2, hour: 6 });
  });

  it("wakes the camp for an encounter and then sleeps on until morning", async () => {
    const party = await setUp([hero("Ana")], { supplies: { food: 9 } });
    await advance({ hours: 12 });
    dice.push(1);
    await travel.makeCamp(party);
    expect(party.system.travel.nightChecked).toBe(true);
    expect(party.system.supplies.food).toBe(9);
    await travel.makeCamp(party);
    expect(party.system.supplies.food).toBe(8);
    expect(today()).toMatchObject({ day: 2, hour: 6 });
  });

  it("makes the hungry and thirsty suffer instead of resting", async () => {
    const ana = hero("Ana");
    const bo = hero("Bo");
    const party = await setUp([ana, bo], { supplies: { food: 1, water: 2 }, travel: { terrain: "desert", resources: "carried" } });
    dice.push(4);
    await travel.makeCamp(party);
    // One meal: Ana eats, Bo goes hungry. No firewood, so nobody gets good rest.
    expect(party.system.members.map(m => m.food)).toEqual([0, 1]);
    expect(ana.system.hp.value).toBe(3);
    await setWeather(today().dayIndex, { key: "clear", temp: 70 });
    dice.push(4);
    await travel.makeCamp(party);
    // Second day hungry for Bo (+1), first day thirsty for both (+2).
    expect(bo.system.strain.value).toBe(5);
    expect(ana.system.strain.value).toBe(4);
  });

  it("forces a save when strain runs past the maximum", async () => {
    const ana = hero("Ana", [], { strain: { value: 10 } });
    const party = await setUp([ana], { supplies: { food: 5 }, travel: { terrain: "desert" } });
    dice.push(4);
    await travel.makeCamp(party);
    expect(ana.system.strain.value).toBe(10);
    expect(text()).toContain("Physical");
  });

  it("forages with the best forager and keeps the food fresh for three days", async () => {
    const ana = hero("Ana", [{ type: "skill", name: "Survive", system: { level: 2 } }]);
    const party = await setUp([hero("Bo"), ana], { travel: { terrain: "lightForest", activity: "forageHalf" } });
    dice.push(5, 6, 4); // no encounter, 2d6 = 6 (+2 meets 8), 1d6 = 4 (+2 -1)
    await travel.spendDay(party);
    expect(party.system.supplies.fresh).toEqual([{ units: 5, days: 3 }]);
    expect(party.system.travel).toMatchObject({ used: 5, streak: 0, foraged: true, dayChecked: false });
    expect(text()).toContain("Ana leads");
    await travel.preserveForage(party);
    expect(party.system.supplies).toMatchObject({ food: 5, fresh: [] });
  });

  it("makes foraging harder once a day, not once a try", async () => {
    const party = await setUp([hero("Ana")], { supplies: { food: 9 }, travel: { terrain: "lightForest", activity: "forageHalf" } });
    dice.push(5, 2, 5, 2);
    await travel.spendDay(party);
    await travel.spendDay(party);
    expect(party.system.travel).toMatchObject({ used: 10, streak: 0, foraged: true });
    dice.push(5);
    await travel.makeCamp(party);
    expect(party.system.travel).toMatchObject({ streak: 1, foraged: false });
    dice.push(5);
    await travel.makeCamp(party);
    expect(party.system.travel.streak).toBe(1);
  });

  it("passes downtime with everyone recovering", async () => {
    const ana = hero("Ana");
    const party = await setUp([ana]);
    await travel.downtime(party, 7);
    expect(ana.system.hp.value).toBe(10);
    expect(ana.system.strain.value).toBe(0);
    expect(today().day).toBe(8);
    expect(passed.at(-1)).toMatchObject({ days: 7, reason: "downtime" });
  });
});

describe("dungeon turns", () => {
  it("counts turns, rolls checks on schedule and stops on an encounter", async () => {
    await setUp([hero("Ana")]);
    await enterSite();
    await updateDungeon({ interval: 2 });
    dice.push(4, 1);
    await takeTurns(6, "search");
    expect(dungeon().turn).toBe(4);
    expect(today()).toMatchObject({ hour: 8, minute: 40 });
    expect(text()).toContain("feet away in a corridor");
    expect(dungeon().log).toHaveLength(4);
    await undoTurn();
    expect(dungeon().turn).toBe(3);
    expect(today().minute).toBe(30);
  });

  it("returns scene Effort each turn", async () => {
    const ana = hero("Ana", [], { effort: { max: 2, scene: 1 } });
    await setUp([ana]);
    await enterSite();
    await takeTurns(1);
    expect(ana.system.effort.scene).toBe(0);
  });

  it("returns Effort from every tradition's pool on a turn and after camping", async () => {
    const mage = name => ({ type: "class", name, system: { effortSkill: "magic", effortAttributes: "int", effortBase: 1, artTradition: name, progression: [] } });
    const ana = hero("Ana", [mage("High Mage"), mage("Healer")], { effort: { pools: { "high-mage": { scene: 1, day: 0 }, healer: { scene: 0, day: 1 } } } });
    const party = await setUp([ana], { supplies: { food: 5 } });
    expect(ana.system.effort).toMatchObject({ scene: 1, day: 1 });
    await enterSite();
    await takeTurns(1);
    expect(ana.system.effort).toMatchObject({ scene: 0, day: 1 });
    dice.push(4);
    await travel.makeCamp(party);
    expect(ana.system.effort).toMatchObject({ scene: 0, day: 0 });
  });

  it("burns torches down, spends them, and puts the token's light out", async () => {
    const ana = hero("Ana", [gear("Torch", 2)]);
    const lights = [];
    ana.tokens = [{ update: async change => lights.push(change.light) }];
    await setUp([ana]);
    await lightSource(ana, ana.items[0].id);
    expect(ana.items[0].system.quantity).toBe(1);
    expect(lights[0]).toMatchObject({ bright: 30 });
    await updateDungeon({ interval: 0 });
    await takeTurns(5);
    await settle();
    expect(lightsOf(ana)[0].remaining).toBe(600);
    expect(text()).toContain("last turn");
    await takeTurns(1);
    await settle();
    expect(lightsOf(ana)).toEqual([]);
    expect(lights.at(-1)).toEqual({ bright: 0, dim: 0 });
  });

  it("uses torches and oil packed inside starting kits", async () => {
    const ana = hero("Ana", [gear("Tinder box and 3 torches"), gear("Lantern, tinder box, and 2 pint flasks of oil")]);
    await lightSource(ana, ana.items[0].id);
    await lightSource(ana, ana.items[1].id);
    expect(lightChoices(ana).map(c => c.label)).toEqual(["Torch (2 left)", "Lantern (oil: 1)", "Magical light"]);
    expect(ana.items[0].system.quantity).toBe(1);
  });

  it("doesn't burn a light that has been put out", async () => {
    const ana = hero("Ana", [gear("Torch")]);
    await lightSource(ana, ana.items[0].id);
    await toggleLight(ana, lightsOf(ana)[0].id);
    await advance({ hours: 5 });
    await settle();
    expect(lightsOf(ana)[0].remaining).toBe(3600);
  });
});
