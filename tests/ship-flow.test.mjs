import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { FakeItem, addActor, chat, dice, settle, useStrings, warnings } from "./fake-world.mjs";

useStrings(Object.assign({}, ...["en", "en-time", "en-ship"].map(f => JSON.parse(readFileSync(`lang/${f}.json`, "utf8")))));
CONFIG.WWN = (await import("../module/config.mjs")).WWN;
const { CharacterData } = await import("../module/data/actor-character.mjs");
CONFIG.Actor.dataModels.character = CharacterData;
CONFIG.Actor.documentClass = (await import("../module/documents/actor.mjs")).WwnActor;
const { registerClock } = await import("../module/time/clock.mjs");
const { registerWeather } = await import("../module/time/weather.mjs");
const { registerShips, command } = await import("../module/ship/register.mjs");
const { shipCheck, shipState } = await import("../module/ship/common.mjs");
registerClock();
registerWeather();
registerShips();
game.settings.register("wwn-auto", "autoApplyDamage", { default: false });

const text = () => chat.map(c => c.content).join("\n");
const part = (name, system) => ({ type: "shipPart", name, system });
const cannon = part("Test gun", { kind: "gun", tons: 1, crew: 2, range: "far", damage: "1d6", alt: { name: "Shards", range: "near", damage: "1d4", harm: "crew" } });
const beak = part("Test beak", { kind: "ram", tons: 1, damage: "1d10" });
const ship = (name, system = {}, items = [cannon]) => addActor({
  type: "ship", name, items,
  system: { hull: { size: "small", hp: 20, ac: 12, grace: 0, crewMin: 4, cargo: 20 }, hp: { value: 20 }, supplies: { stores: 30, food: 100, water: 100 }, crew: { marines: 20 }, skill: 1, ...system }
});
const action = (effect, department, cost = 0, limit = "") => {
  const item = new FakeItem({ type: "shipAction", name: effect });
  item.prepare({ effect, department, cost, limit });
  game.items.push(item);
  return item.uuid;
};
const table = (kind, key, rows) => game.tables.push({
  uuid: `RollTable.${kind}`, formula: "1d10", getFlag: (_, k) => (k === "shipTable" ? kind : undefined),
  results: rows.map((row, i) => ({ name: row.name, description: "", range: [i + 1, i + 1], flags: { "wwn-auto": { [key]: row.value } } }))
});
const act = (s, uuid, opts = {}, who = "office:gunner") => command(s, "act", { action: uuid, who, opts });
const b = s => s.system.battle;

/** Two ships in range of each other, the first to act, with Command Points to spend. */
async function fight(range = "near", more = {}) {
  const [us, them] = [ship("Heron", more.us, more.items), ship("Gull", more.them)];
  dice.push(9, 5);
  await command(us, "start", { foe: them.uuid, range });
  await us.update({ "system.battle.cp": 10 });
  return [us, them];
}

beforeEach(async () => {
  for (const list of [game.actors, game.tables, game.items, chat, dice, warnings]) list.length = 0;
  game.user.isGM = true;
  await game.settings.set("wwn-auto", "autoApplyDamage", false);
});

describe("a battle between ships", () => {
  it("starts with the better lookout and passes the turn back and forth", async () => {
    const [us, them] = await fight("sighted", { them: { npc: true, commandPoints: 5 } });
    expect(b(us)).toMatchObject({ active: true, acting: true, foe: them.uuid, range: "sighted" });
    expect(b(them)).toMatchObject({ active: true, acting: false, foe: us.uuid });
    await command(us, "endTurn");
    expect(b(them)).toMatchObject({ acting: true, cp: 5, round: 1 });
    await command(them, "endTurn");
    expect(b(us)).toMatchObject({ acting: true, cp: 0, round: 2 });
    expect(await command(them, "endTurn")).toHaveProperty("error");
  });

  it("fires, applies a hit from the card and undoes it", async () => {
    const [us, them] = await fight("far");
    const fireAll = action("fireAll", "gunner", 3);
    dice.push(15, 4);
    await act(us, fireAll, { shots: [{ id: us.items[0].id }] });
    expect(b(us).cp).toBe(7);
    const card = chat.at(-1);
    expect(card.getFlag("wwn-auto", "gunnery").rows[0]).toMatchObject({ total: 16, hit: true, hull: 4, applied: null });
    expect(them.system.hp.value).toBe(20);
    await command(them, "shot", { message: card.id, index: 0, action: "apply" });
    expect(them.system.hp.value).toBe(16);
    await command(them, "shot", { message: card.id, index: 0, action: "undo" });
    expect(them.system.hp.value).toBe(20);
  });

  it("uses the other shot against the crew, and lets the captain take a crisis instead of a hit", async () => {
    table("crises", "crisis", [{ name: "Smouldering", value: "fire" }]);
    const [us, them] = await fight("near");
    const fireAll = action("fireAll", "gunner", 0);
    dice.push(15, 3);
    await act(us, fireAll, { shots: [{ id: us.items[0].id, alt: true }] });
    const card = chat.at(-1);
    await command(them, "shot", { message: card.id, index: 0, action: "apply" });
    expect(them.system).toMatchObject({ casualties: 3 });
    expect(them.system.strength.value).toBe(17);
    dice.push(1);
    await command(them, "shot", { message: card.id, index: 0, action: "hold" });
    expect(them.system.casualties).toBe(0);
    expect(b(them).crises).toMatchObject([{ key: "fire", name: "Smouldering" }]);
    expect(await command(them, "shot", { message: card.id, index: 0, action: "hold" })).toEqual({});
    // Fire eats at the hull when the round ends.
    dice.push(5);
    await command(us, "endTurn");
    await command(them, "endTurn");
    expect(them.system.hp.value).toBe(15);
  });

  it("will not spend points a ship lacks, or let a used-up action repeat", async () => {
    const [us] = await fight();
    await us.update({ "system.battle.cp": 1 });
    expect(await act(us, action("fireAll", "gunner", 3), { shots: [{ id: us.items[0].id }] })).toHaveProperty("error");
    const once = action("ready", "gunner", 0, "round");
    expect(await act(us, once)).toEqual({});
    expect(await act(us, once)).toHaveProperty("error");
    expect(b(us)).toMatchObject({ cp: 1, boosts: ["ready"] });
  });

  it("gives a hero who does a general action nothing else to do", async () => {
    const [us] = await fight();
    expect(await act(us, action("duty", "general"), {}, "office:bosun")).toEqual({});
    expect(b(us).cp).toBe(11);
    expect(await act(us, action("tend", "bosun", 2), {}, "office:bosun")).toHaveProperty("error");
  });

  it("steers closer, rams and grapples", async () => {
    const [us, them] = await fight("near", { us: { hull: { size: "small", propulsion: "oar", hp: 20, ac: 12, crewMin: 4, cargo: 20, rowers: 5 }, crew: { marines: 20, rowers: 5 } }, items: [beak] });
    dice.push(10, 4, 7);
    await act(us, action("ram", "helmsman", 4), { grapple: true }, "office:helmsman");
    expect(b(us)).toMatchObject({ range: "abreast", grappled: true, cp: 6 });
    expect(b(them)).toMatchObject({ range: "abreast", grappled: true });
    expect(chat.at(-1).getFlag("wwn-auto", "gunnery") ?? chat.at(-2).getFlag("wwn-auto", "gunnery")).toMatchObject({ rows: [{ hull: 7 }] });
    // Grappled ships can't be steered.
    expect(await act(us, action("setCourse", "helmsman", 4), { direction: "farther" }, "office:helmsman")).toHaveProperty("error");
  });

  it("boards, fights and buries the dead", async () => {
    const [us, them] = await fight("abreast");
    dice.push(9, 5);
    await act(us, action("grapple", "bosun", 2), {}, "office:bosun");
    expect(b(them).grappled).toBe(true);
    await act(us, action("engage", "arms", 1), {}, "office:arms");
    // Two dice each: 11 against 5 costs them 6 and 2 more, us 2. They pass their one Morale check.
    dice.push(11, 5, 4);
    await command(us, "endTurn", { distracted: 0 });
    expect(them.system.casualties).toBe(8);
    expect(us.system.casualties).toBe(2);
    dice.push(10, 10);
    await command(us, "end");
    expect(b(us).active || b(them).active).toBe(false);
    // Half the fallen, less the healing of a level-1 crew: 45%.
    expect(them.system.crew.marines).toBe(16);
    expect(them.system.casualties).toBe(4);
  });

  it("strikes with an acute crisis a round later, unless someone deals with it", async () => {
    const [us, them] = await fight();
    await command(us, "addCrisis", { key: "hull" });
    await command(us, "addCrisis", { key: "hull" });
    const [first] = b(us).crises;
    dice.push(12);
    await act(us, action("crisis", "general"), { crisis: first.id, attribute: "int", skill: "Craft", difficulty: 8 }, "office:bosun");
    expect(b(us).crises).toHaveLength(1);
    await command(us, "endTurn");
    await command(them, "endTurn");
    expect(us.system.hp.value).toBe(20);
    dice.push(3);
    await command(us, "endTurn");
    await command(them, "endTurn");
    expect(us.system.hp.value).toBe(17);
    expect(b(us).crises).toHaveLength(0);
  });

  it("ends when one ship leaves the other behind", async () => {
    const [us, them] = await fight("sighted");
    dice.push(10, 4);
    await act(us, action("setCourse", "helmsman", 4), { direction: "farther" }, "office:helmsman");
    expect(b(us).range).toBe("beyond");
    await command(us, "endTurn");
    await command(them, "endTurn");
    expect(b(us).active).toBe(false);
    expect(b(them).active).toBe(false);
  });

  it("holds a player to player orders and to people they play", async () => {
    const [us] = await fight();
    const gm = { ...game.user };
    const player = { id: "p1", isGM: false };
    const { get } = game.users;
    game.users.get = id => ({ gm, p1: player })[id];
    us.testUserPermission = user => user !== player;
    const ask = (kind, data) => CONFIG.queries["wwn-auto.ship"]({ ship: us.uuid, kind, data, user: "p1" });
    expect(await ask("pay", {})).toHaveProperty("error");
    const hero = addActor({ type: "character", name: "Mira", system: { level: 2 } });
    await us.update({ "system.roster": [{ uuid: hero.uuid }] });
    const duty = action("duty", "general");
    expect(await ask("act", { action: duty, who: "office:bosun" })).toHaveProperty("error");
    expect(await ask("act", { action: duty, who: hero.uuid })).toEqual({});
    expect(await ask("end", {})).toHaveProperty("error");
    game.users.get = get;
  });

  it("does not believe an order that only claims to come from the GM", async () => {
    const [us] = await fight();
    const order = { ship: us.uuid, kind: "endTurn", data: {}, user: "gm" };
    expect(await CONFIG.queries["wwn-auto.ship"](order)).toHaveProperty("error");
    expect(b(us).acting).toBe(true);
    expect(await CONFIG.queries["wwn-auto.ship"](order, { user: game.user })).not.toHaveProperty("error");
    expect(b(us).acting).toBe(false);
  });

  it("only fights a boarding action once the crew has gone over the side", async () => {
    const [us, them] = await fight("abreast");
    expect(await command(us, "boarding", {})).toHaveProperty("error");
    expect(them.system.casualties).toBe(0);
  });

  it("lets defenders who throw boarders back cut the grapples", async () => {
    const [us, them] = await fight("abreast");
    dice.push(9, 5);
    await act(us, action("grapple", "bosun", 2), {}, "office:bosun");
    await act(us, action("engage", "arms", 1), {}, "office:arms");
    dice.push(5, 11, 4);
    await command(us, "endTurn", { distracted: 0 });
    expect(b(them).won).toBe(true);
    expect(b(us).won).toBe(false);
  });
});

describe("a voyage", () => {
  it("sails, eats, wears and arrives", async () => {
    const us = ship("Heron", { voyage: { destination: "The Point", distance: 150 } });
    const before = game.time.worldTime;
    dice.push(5);
    await command(us, "sail");
    expect(us.system.supplies).toMatchObject({ food: 80, water: 80, stores: 29 });
    expect(us.system.voyage).toMatchObject({ miles: 100, careened: 1, refitted: 1 });
    expect(game.time.worldTime - before).toBe(86400);
    dice.push(5);
    await command(us, "sail");
    expect(us.system.voyage.miles).toBe(150);
    expect(text()).toContain("The Point");
    await settle();
  });

  it("runs an event the table describes", async () => {
    table("events", "shipEvent", [{ name: "Squall", value: { attributes: ["int"], skill: "Sail", difficulty: 10, effect: "hull" } }]);
    const us = ship("Heron");
    dice.push(1, 1, 5);
    await command(us, "sail");
    expect(us.system.hp.value).toBe(16);
    expect(text()).toContain("Squall");
  });

  it("turns to another skill when the ship is too neglected to answer to Sail", async () => {
    const us = ship("Heron", { crew: { seamen: 10, marines: 0 }, voyage: { careened: 400, refitted: 400 } });
    expect(shipState(us).failsSail).toBe(true);
    dice.push(9);
    expect((await shipCheck(us, { actor: null, attributes: ["int"], skills: ["Sail", "Craft"] })).total).toBeGreaterThan(-Infinity);
    dice.push(9);
    expect((await shipCheck(us, { actor: null, attributes: ["int"], skills: ["Sail"] })).total).toBe(-Infinity);
  });

  it("drifts off course without inventing a destination", async () => {
    table("events", "shipEvent", [{ name: "Fog", value: { attributes: ["int"], skill: "Sail", difficulty: 15, effect: "lost" } }]);
    const us = ship("Heron");
    dice.push(1, 1, 2);
    await command(us, "sail");
    expect(us.system.voyage.distance).toBe(0);
    expect(text()).toContain("100 miles from where you thought");
  });

  it("starves people of note only once the crew has gone short", async () => {
    const mira = addActor({ type: "character", name: "Mira", system: { level: 2, strain: { value: 0 } } });
    const us = ship("Heron", { roster: [{ uuid: mira.uuid }], supplies: { food: 100, water: 0, stores: 30 } });
    dice.push(5);
    await command(us, "sail");
    expect(us.system.roster[0]).toMatchObject({ food: 0, water: 1 });
    expect(mira.system.strain.value).toBeGreaterThan(0);
    const fed = ship("Gull", { roster: [{ uuid: mira.uuid }], supplies: { food: 100, water: 20, stores: 30 } });
    dice.push(5);
    await command(fed, "sail");
    expect(fed.system.roster[0].water).toBe(0);
  });

  it("tests a hungry crew's nerve", async () => {
    const us = ship("Heron", { supplies: { food: 0, water: 100, stores: 30 }, morale: 7 });
    dice.push(5, 11);
    await command(us, "sail");
    expect(us.system.voyage.unrest).toBe(1);
  });

  it("repairs in port as far as time, supplies and silver go", async () => {
    const us = ship("Heron", { hull: { size: "small", hp: 20, crewMin: 4, cargo: 20, price: 5000 }, hp: { value: 10 }, funds: 500, supplies: { repair: 2, stores: 30 } }, [{ ...cannon, system: { ...cannon.system, disabled: true } }]);
    // Skill 1 twice is 2 points a day: 3 days mend 6, two from supplies and four bought.
    await command(us, "port", { days: 3, job: "repair", buy: true, fresh: true });
    expect(us.system.hp.value).toBe(16);
    expect(us.system.supplies.repair).toBe(0);
    expect(us.system.funds).toBe(500 - 60 - 160);
    expect(us.items[0].system.disabled).toBe(true);
    expect(await command(us, "port", { days: 7, job: "refit" })).toHaveProperty("error");
  });

  it("slows a neglected, short-handed ship", () => {
    const us = ship("Heron", { crew: { seamen: 2 }, voyage: { careened: 140 } });
    expect(shipState(us)).toMatchObject({ months: 2, grace: -5, miles: 25 });
  });
});
