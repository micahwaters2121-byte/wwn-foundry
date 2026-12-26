import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { addActor, chat, dice, settle, useStrings } from "./fake-world.mjs";

useStrings(JSON.parse(readFileSync("lang/en.json", "utf8")));
const { CharacterData } = await import("../module/data/actor-character.mjs");
CONFIG.Actor.dataModels.character = CharacterData;
CONFIG.WWN = (await import("../module/config.mjs")).WWN;
const { WwnActor } = await import("../module/documents/actor.mjs");
CONFIG.Actor.documentClass = WwnActor;
Object.assign(globalThis.canvas ??= {}, { tokens: { controlled: [] } });
game.items = [];
game.packs = [];
game.messages = { get: id => chat.find(m => m.id === id) };
game.settings.register("wwn-auto", "optionalContent", { default: {} });
let ids = 0;
ChatMessage.create = async data => {
  const message = {
    id: `m${++ids}`, ...data,
    getFlag(scope, key) { return this.flags?.[scope]?.[key]; },
    async setFlag(scope, key, value) { ((this.flags ??= {})[scope] ??= {})[key] = value; },
    async update(change) { Object.assign(this, change); }
  };
  chat.push(message);
  Hooks.callAll("createChatMessage", message);
  return message;
};
const gritty = await import("../module/character/gritty.mjs");
const { registerGrants } = await import("../module/character/grants.mjs");
gritty.registerGrittyRules();
registerGrants();

const on = async (...keys) => { for (const k of ["slowHealing", "maimingWounds", "moreStrain"]) await game.settings.set("wwn-auto", k, keys.includes(k)); };
const hero = (items = [], system = {}) => addActor({
  type: "character", name: "Ada", items,
  system: { attributes: { con: { value: 10 } }, level: 1, hp: { value: 1, max: 6 }, strain: { value: 0 }, ...system }
});
const wounds = a => a.items.filter(i => i.getFlag("wwn-auto", "injury"));

beforeEach(async () => { chat.length = 0; dice.length = 0; await on(); });

describe("slow healing", () => {
  it("does nothing while it is off", async () => {
    expect(await gritty.rollSlowHealing(hero())).toBeNull();
  });

  it("leaves permanent Strain that rest cannot remove, and a physician can improve it", async () => {
    await on("slowHealing");
    const ada = hero();
    dice.push(20, 1, 1); // one save made against 15
    const card = await gritty.rollSlowHealing(ada);
    await settle();
    expect(ada.system.strain).toMatchObject({ value: 2, permanent: 2 });
    await ada.rest({ nights: 3 });
    expect(ada.system.strain.value).toBe(2);
    dice.push(20, 1); // the two failures again
    Hooks.callAll("createChatMessage", { getFlag: () => ({ tends: card.id, success: true }) });
    await settle();
    expect(ada.system.strain).toMatchObject({ value: 1, permanent: 1 });
    expect(wounds(ada)).toHaveLength(1);
    expect(card.getFlag("wwn-auto", "injuryCard").tended).toBe(true);
  });

  it("stops Frail characters from losing Strain", async () => {
    const ada = hero([], { frail: true, strain: { value: 4 } });
    await ada.rest();
    expect(ada.system.strain.value).toBe(4);
    await on("slowHealing");
    await ada.rest({ nights: 8 });
    expect(ada.system).toMatchObject({ strain: { value: 4 }, frail: true });
  });

  it("ends Frailty with a week in bed", async () => {
    const ada = hero([], { frail: true, strain: { value: 4 }, hp: { value: 1, max: 6 } });
    await ada.rest({ nights: 8 });
    expect(ada.system).toMatchObject({ strain: { value: 3 }, hp: { value: 2 }, frail: false });
  });
});

describe("maiming wounds", () => {
  const table = { uuid: "RollTable.maim", flags: { "wwn-auto": { toolTable: "maimingWound" } } };
  const draw = (name, flags = {}) => { table.roll = async () => ({ roll: { total: 9 }, results: [{ name, flags: { "wwn-auto": flags } }] }); };
  beforeEach(() => { if (!game.tables.includes(table)) game.tables.push(table); });

  it("adds the injury with its effects after a failed save, and never twice", async () => {
    await on("maimingWounds");
    const ada = hero([], { attributes: { con: { value: 14 } } });
    draw("Infected wound", { rules: [{ key: "score", value: -2, text: "con", minLevel: 1 }] });
    dice.push(20);
    expect(await gritty.rollMaiming(ada)).toBeNull();
    dice.push(1);
    const card = await gritty.rollMaiming(ada);
    expect(ada.system.attributes.con.mod).toBe(0);
    dice.push(1);
    await gritty.rollMaiming(ada);
    expect(wounds(ada)).toHaveLength(1);
    dice.push(19);
    Hooks.callAll("createChatMessage", { getFlag: () => ({ tends: card.id, success: true, healLevel: 1 }) });
    await settle();
    expect(wounds(ada)).toHaveLength(0);
    expect(ada.system.attributes.con.mod).toBe(1);
  });

  it("kills at once when the result is deadly", async () => {
    await on("maimingWounds");
    const ada = hero();
    draw("A mortal blow", { deadly: true, harmless: true });
    dice.push(1);
    await gritty.rollMaiming(ada);
    expect(ada.statuses.has("dead")).toBe(true);
  });

  it("leaves nothing behind for a flesh wound", async () => {
    await on("maimingWounds");
    const ada = hero();
    draw("Flesh wound", { harmless: true });
    dice.push(1);
    await gritty.rollMaiming(ada);
    expect(wounds(ada)).toHaveLength(0);
  });
});

describe("more System Strain", () => {
  it("costs a point per save, exhausts at the maximum, and returns three a night", async () => {
    await on("moreStrain");
    const ada = hero([], { strain: { value: 9 } });
    await ada.rollSave("luck");
    await settle();
    expect(ada.system.strain.value).toBe(10);
    expect(ada.statuses.has("exhausted")).toBe(true);
    await ada.rest();
    await settle();
    expect(ada.system.strain.value).toBe(7);
    expect(ada.statuses.has("exhausted")).toBe(false);
  });
});

describe("what items bring", () => {
  it("adds granted items once, removes them with the item, and gives points", async () => {
    const ada = hero();
    const [art] = await ada.createEmbeddedDocuments("Item", [{
      type: "art", name: "Blade", system: {}, flags: { "wwn-auto": { grantsPoints: 3, grantsItems: [{ name: "Blade (one hand)", type: "weapon", system: {} }] } }
    }]);
    await settle();
    expect(ada.items.filter(i => i.type === "weapon")).toHaveLength(1);
    expect(ada.system.advancement.expertPoints).toBe(3);
    Hooks.callAll("createItem", art, {}, "gm");
    await settle();
    expect(ada.items.filter(i => i.type === "weapon")).toHaveLength(1);
    await ada.deleteEmbeddedDocuments("Item", [art.id]);
    await settle();
    expect(ada.items).toHaveLength(0);
  });

  it("raises a focus already owned, or gives a free pick when it is at its best", async () => {
    const levels = { one: "<p>a</p>", two: "<p>b</p>" };
    const ada = hero([{ type: "focus", name: "Nullifier", system: { level: 1, levels } }]);
    const gift = () => ({ type: "art", name: "Gift", system: {}, flags: { "wwn-auto": { grantsFocus: "Nullifier" } } });
    await ada.createEmbeddedDocuments("Item", [gift()]);
    await settle();
    expect(ada.items[0].system.level).toBe(2);
    await ada.createEmbeddedDocuments("Item", [gift()]);
    await settle();
    expect(ada.system.advancement.focusPicks).toBe(1);
  });
});
