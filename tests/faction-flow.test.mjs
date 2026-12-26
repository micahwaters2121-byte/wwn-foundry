import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { FakeItem, addActor, chat, dice, useStrings } from "./fake-world.mjs";

useStrings(Object.assign({}, ...["en", "gm/en"].map(f => JSON.parse(readFileSync(`lang/${f}.json`, "utf8")))));
CONFIG.WWN = (await import("../module/config.mjs")).WWN;
CONFIG.Actor.dataModels.faction = (await import("../module/data/actor-faction.mjs")).FactionData;
const { AssetData } = await import("../module/data/faction-items.mjs");
CONFIG.Item.dataModels.asset = AssetData;
Roll.validate = () => true;
FakeItem.prototype.delete = function() { return this.parent.deleteEmbeddedDocuments("Item", [this.id]); };
const ops = await import("../module/faction/ops.mjs");
const { FactionTurnApp, factionTurnState, registerFactionTurnSetting } = await import("../module/faction/turn-app.mjs");
foundry.utils.mergeObject ??= (a, b) => Object.assign(a, b);
registerFactionTurnSetting();

const asset = (name, system = {}) => ({ type: "asset", name, system: { category: "force", hp: { value: 6, max: 6 }, location: "Port", ...system } });
const faction = (name, items = [], system = {}) => addActor({ type: "faction", name, items, system: { force: 3, cunning: 3, wealth: 3, treasure: 5, hp: { value: 10 }, ...system } });
const text = () => chat.map(c => c.content).join("\n");

beforeEach(() => { for (const list of [game.actors, chat, dice]) list.length = 0; });

describe("faction turns", () => {
  it("draws no counterattack on an asset that is immune to them", async () => {
    const fight = async noCounter => {
      const us = faction("Us", [asset("Knives", { attack: { stat: "force", against: "force", damage: "1d6", noCounter } })]);
      const them = faction("Them", [asset("Wall", { counter: "1d4" })]);
      dice.push(1, 9, 3);
      await ops.attackAsset(us.items[0], them.items[0]);
      dice.length = 0;
      return us.items[0].system.hp.value;
    };
    expect(await fight(false)).toBe(3);
    expect(await fight(true)).toBe(6);
    expect(text()).toContain("Knives");
  });

  it("makes the goal harder for a base planted against a rival", async () => {
    const goal = { name: "Expand", metric: "plantBase", difficulty: 1, target: 1, progress: 0 };
    const quiet = faction("Quiet", [], { goal });
    await ops.countBase(quiet);
    expect(quiet.system.goal).toMatchObject({ progress: 1, difficulty: 1 });
    const bold = faction("Bold", [], { goal });
    await ops.countBase(bold, { contested: true });
    expect(bold.system.goal).toMatchObject({ progress: 1, difficulty: 2 });
  });

  it("lets go of some goals without a price", async () => {
    const free = faction("Free", [], { goal: { name: "Peace", freeDrop: true } });
    await ops.abandonGoal(free);
    expect(free.system.paralysed).toBe(false);
    const bound = faction("Bound", [], { goal: { name: "War" } });
    await ops.abandonGoal(bound);
    expect(bound.system.paralysed).toBe(true);
  });

  it("won't sell what can't be sold", async () => {
    const us = faction("Us", [asset("Holy site", { unsellable: true, cost: 4 }), asset("Guards", { cost: 4 })]);
    expect(await ops.sellAsset(us.items[0])).toBe(null);
    await ops.sellAsset(us.items[1]);
    expect(us.items.map(i => i.name)).toEqual(["Holy site"]);
    expect(us.system.treasure).toBe(7);
  });

  it("rolls for troops who weren't paid", async () => {
    const us = faction("Us", [asset("Leavers", { upkeep: 1 }), asset("Rogues", { upkeep: 1 })]);
    dice.push(3);
    await ops.rollDesertion(us.items[0]);
    dice.push(4);
    await ops.rollDesertion(us.items[0]);
    expect(us.items.map(i => [i.name, i.system.disabled])).toEqual([["Rogues", true]]);
  });

  it("takes a double click once and starts from the turn as it was saved", async () => {
    const us = faction("Us");
    const app = new FactionTurnApp();
    Object.assign(app, { render: async () => app, element: { querySelector: () => null, querySelectorAll: () => [] } });
    const { collect } = FactionTurnApp.DEFAULT_OPTIONS.actions;
    // The window still holds an old copy; the setting is what counts.
    app._turn = factionTurnState();
    await game.settings.set("wwn-auto", "factionTurn", {
      ...factionTurnState(), active: true, number: 1, index: 0, step: "upkeep", order: [{ id: us.id, alive: true }], log: [],
      progress: { contests: [], attacked: [], used: [], repairs: {} }
    });
    const before = us.system.treasure;
    await Promise.all([collect.call(app, {}, {}), collect.call(app, {}, {})]);
    expect(us.system.treasure).toBe(before + us.system.income);
    expect(factionTurnState().log).toMatchObject([{ id: us.id, faction: "Us" }]);
  });
});
