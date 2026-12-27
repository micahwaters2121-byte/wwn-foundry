import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { addActor, chat, dice, settle, useStrings, warnings } from "./fake-world.mjs";

const read = path => JSON.parse(readFileSync(path, "utf8"));
useStrings({ ...read("lang/en.json"), ...read("lang/en-character.json"), ...read("lang/gm/en.json") });
const { CharacterData } = await import("../module/data/actor-character.mjs");
const { NpcData } = await import("../module/data/actor-npc.mjs");
Object.assign(CONFIG.Actor.dataModels, { character: CharacterData, npc: NpcData });
CONFIG.WWN = (await import("../module/config.mjs")).WWN;
Object.assign(globalThis.canvas ??= {}, { tokens: { controlled: [], placeables: [] } });
for (const key of ["autoApplyDamage", "slowHealing", "maimingWounds", "moreStrain", "slowMagic", "pacifistMagic"]) {
  game.settings.register("wwn-auto", key, { default: false });
}
game.settings.register("wwn-auto", "hideEnemyInfo", { default: true });
game.settings.register("wwn-auto", "dungeon", { default: {} });
foundry.applications.ux.TextEditor = { implementation: { enrichHTML: async s => s } };
Roll.validate = () => true;
Roll.replaceFormulaData = formula => formula;
CONFIG.ActiveEffect = { documentClass: { fromStatusEffect: async id => ({ toObject: () => ({ name: id, statuses: [id] }), updateSource() {} }) } };

/** The actor the system uses, with working Active Effects. */
const { WwnActor } = await import("../module/documents/actor.mjs");
let ids = 0;
CONFIG.Actor.documentClass = class extends WwnActor {
  effects = Object.assign([], { has(id) { return this.some(e => e.id === id); } });
  async createEmbeddedDocuments(type, list) {
    if (type !== "ActiveEffect") return super.createEmbeddedDocuments(type, list);
    for (const data of list) {
      this.effects.push({ ...data, id: `e${++ids}`, parent: this, statuses: new Set(data.statuses), getFlag(scope, key) { return this.flags?.[scope]?.[key]; } });
    }
    this.#sync();
  }
  async deleteEmbeddedDocuments(type, gone) {
    if (type !== "ActiveEffect") return super.deleteEmbeddedDocuments(type, gone);
    const removed = this.effects.filter(e => gone.includes(e.id));
    for (const e of removed) this.effects.splice(this.effects.indexOf(e), 1);
    this.#sync();
    for (const e of removed) Hooks.callAll("deleteActiveEffect", e, {}, "gm");
  }
  #sync() { this.statuses = new Set(this.effects.flatMap(e => [...e.statuses])); }
};
ChatMessage.create = (create => async data => {
  const message = await create(data);
  Hooks.callAll("createChatMessage", message);
  return message;
})(ChatMessage.create);

const { registerGrappling, contestManeuver, heldBy, holding, breakFree, moveHeld, release } = await import("../module/combat/grapple.mjs");
const { applyDamage } = await import("../module/combat/spell-card.mjs");
const { actionsFor, runCombatAction } = await import("../module/combat/actions.mjs");
const { registerConditions } = await import("../module/character/conditions.mjs");
const { rollChase, rollFalls, rollPoison, rollSuffocation } = await import("../module/gm/hazards.mjs");
CONFIG.statusEffects = {};
registerConditions();
registerGrappling();

const tokenOf = actor => ({ name: actor.name, actor, document: { uuid: `Token.${actor.id}` } });
const target = (...actors) => { game.user.targets = new Set(actors.map(tokenOf)); };
const choose = (...actors) => { canvas.tokens.controlled = actors.map(tokenOf); };
const answer = values => { foundry.applications.api.DialogV2.prompt = async () => values; };
const fists = { type: "weapon", name: "Fists", system: { damage: "1d2", attributes: ["str"], skill: "punch", location: "readied", shock: { value: 0, ac: 0 } } };
const pc = (name = "Ada", system = {}) => addActor({ name, type: "character", items: [fists], system: { hp: { value: 10, max: 10 }, ...system } });
const npc = (name = "Bandit", system = {}) => addActor({ name, type: "npc", system: { ac: 10, skill: 0, hp: { value: 10, max: 10 }, damage: "Wpn", ...system } });
const contest = () => chat.at(-1).getFlag("wwn-auto", "contest");

/** Hit with a maneuver and make its opposed check: the attacker's dice, then the defender's. */
async function maneuver(kind, attacker, defender, [own, foes], choice = { size: "man" }) {
  target(defender);
  answer(choice);
  dice.push(19);
  const card = await runCombatAction(attacker, kind);
  dice.push(own, foes);
  await contestManeuver(card, 0);
  await settle();
  return card;
}

beforeEach(() => {
  chat.length = dice.length = warnings.length = game.actors.length = 0;
  game.combat = null;
  game.combats = [];
  choose();
  target();
});

describe("shoving", () => {
  it("does no damage and knocks the foe prone when the check is won", async () => {
    const foe = npc();
    const card = await maneuver("shove", pc(), foe, [12, 3], { size: "man", result: "prone" });
    expect(card.getFlag("wwn-auto", "attack").targets[0]).toMatchObject({ hit: true, damage: 0, contested: true });
    expect(foe.statuses.has("prone")).toBe(true);
    expect(await contestManeuver(card, 0)).toBeNull();
  });

  it("is harder against something huge", async () => {
    const foe = npc();
    await maneuver("shove", pc(), foe, [9, 6], { size: "huge", result: "prone" });
    expect(contest().won).toBe(false);
    expect(foe.statuses.has("prone")).toBe(false);
  });

  it("offers no check on a miss, and needs one target", async () => {
    target(npc());
    dice.push(1);
    expect(await contestManeuver(await runCombatAction(pc(), "shove"), 0)).toBeNull();
    target();
    expect(await runCombatAction(pc(), "grapple")).toBeNull();
    expect(warnings).toHaveLength(1);
  });
});

describe("grappling", () => {
  it("holds both, hurts the held one each round, and ends for both", async () => {
    const [ada, foe] = [pc(), npc()];
    await maneuver("grapple", ada, foe, [12, 3]);
    expect(heldBy(foe).map(h => h.partner)).toEqual([ada.uuid]);
    expect(holding(ada).partner).toBe(foe.uuid);
    expect(foe.statuses.has("grappled")).toBe(true);
    expect(actionsFor(ada, "main").some(a => a.id === "moveHeld")).toBe(true);
    expect(actionsFor(foe, "main").some(a => a.id === "breakFree")).toBe(true);

    const before = chat.length;
    Hooks.callAll("updateCombat", { round: 2, combatants: [ada, foe].map(actor => ({ actor })) }, { round: 2 }, { direction: 1 });
    await settle();
    expect(chat.length).toBe(before + 1);
    await applyDamage(chat.at(-1), 0);
    expect(foe.system.hp.value).toBeLessThan(10);

    await release(ada);
    await settle();
    expect([heldBy(foe).length, holding(ada)]).toEqual([0, null]);
  });

  it("does no round damage when the tracker goes back", async () => {
    const [ada, foe] = [pc(), npc()];
    await maneuver("grapple", ada, foe, [12, 3]);
    const before = chat.length;
    Hooks.callAll("updateCombat", { round: 2, combatants: [{ actor: foe }] }, { round: 2 }, { direction: -1 });
    await settle();
    expect(chat.length).toBe(before);
  });

  it("lets go when the grappler falls", async () => {
    const [ada, foe] = [pc(), npc()];
    await maneuver("grapple", foe, ada, [12, 3]);
    expect(ada.statuses.has("grappled")).toBe(true);
    await foe.update({ "system.hp.value": 0 });
    Hooks.callAll("updateCombat", { round: 2, combatants: [{ actor: ada }] }, { round: 2 }, {});
    await settle();
    expect(ada.statuses.has("grappled")).toBe(false);
  });

  it("compares one check to break free with every foe", async () => {
    const [ada, a, b] = [pc(), npc("A"), npc("B")];
    await maneuver("grapple", a, ada, [12, 3]);
    await maneuver("grapple", b, ada, [12, 3]);
    dice.push(9, 4, 12);
    await breakFree(ada);
    await settle();
    expect(heldBy(ada).map(h => h.partner)).toEqual([b.uuid]);
    expect(holding(a)).toBeNull();
  });

  it("throws the foe clear, or loses them", async () => {
    const [ada, foe] = [pc(), npc()];
    await maneuver("grapple", ada, foe, [12, 3]);
    answer({ result: "drag" });
    dice.push(12, 3);
    await moveHeld(ada);
    await settle();
    expect(holding(ada)).not.toBeNull();
    answer({ result: "throw" });
    dice.push(12, 3);
    await moveHeld(ada);
    await settle();
    expect(holding(ada)).toBeNull();
    expect(foe.statuses.has("prone")).toBe(true);
    await maneuver("grapple", ada, foe, [12, 3]);
    dice.push(3, 12);
    await moveHeld(ada);
    await settle();
    expect(holding(ada)).toBeNull();
  });

  it("warns about weapons in a grapple", async () => {
    const [ada, foe] = [pc(), npc()];
    ada.items.push(Object.assign(Object.create(Object.getPrototypeOf(ada.items[0])), ada.items[0], { id: "sword", system: { ...ada.items[0].system, skill: "stab" } }));
    await maneuver("grapple", ada, foe, [12, 3]);
    await ada.rollAttack("sword");
    expect(warnings).toEqual(["Ada is in a grapple, and can only make unarmed attacks."]);
  });
});

describe("hazards", () => {
  const spell = () => chat.at(-1).getFlag("wwn-auto", "spell");

  it("roll a fall for each creature, halved by a good leap", async () => {
    choose(pc(), npc());
    await rollFalls({ feet: 40, leap: false, spikes: "1" });
    expect(chat.map(m => m.getFlag("wwn-auto", "spell").damage.formula)).toEqual(["5d6", "5d6"]);
    choose(npc());
    dice.push(12, 7);
    await rollFalls({ feet: 40, leap: true, spikes: "0" });
    expect(spell().damage).toEqual({ total: 7, formula: "2d6" });
  });

  it("choke by hit dice, with a save that magic resistance doesn't help", async () => {
    const foe = npc("Ogre", { hd: 4, save: 15 });
    foe.system.foci = { nullifier: 1 };
    choose(foe);
    await rollSuffocation();
    expect(spell()).toMatchObject({ damage: { total: 4 }, save: "physical", onSave: "negate" });
    dice.push(14);
    const save = await foe.rollSave("physical", { spellMessage: "x", mundane: true });
    expect(save.getFlag("wwn-auto", "check")).toMatchObject({ total: 14, success: false });
  });

  it("poison for half the maximum and some System Strain, all undone together", async () => {
    const ada = pc("Ada", { hp: { value: 9, max: 9 } });
    const max = ada.system.hp.max;
    choose(ada);
    await rollPoison({ potency: "half", strain: "2", difficulty: "10" });
    const card = chat.at(-1);
    const { value } = ada.system.hp;
    await applyDamage(card, 0);
    expect(value - ada.system.hp.value).toBe(Math.max(1, Math.floor(max / 2)));
    expect(ada.system.strain.value).toBe(2);
    await applyDamage(card, 0, true);
    expect([ada.system.hp.value, ada.system.strain.value]).toEqual([value, 0]);
  });

  it("kill slowly with a deadly poison", async () => {
    const ada = pc();
    choose(ada);
    dice.push(3);
    await rollPoison({ potency: "deadly", strain: "0", difficulty: "12" });
    await applyDamage(chat.at(-1), 0);
    await settle();
    expect(ada.statuses.has("mortallyWounded")).toBe(true);
    expect(ada.getFlag("wwn-auto", "mortal").poison).toEqual({ minutes: 3, difficulty: 12 });
  });

  it("give a chase's ties to the party and count who is outnumbered", async () => {
    pc();
    choose(npc("A", { skill: 1, move: "30'" }), npc("B", { skill: 1, move: "30'" }));
    dice.push(8, 7);
    await rollChase({ plan: "0", slowest: "neither", useTurn: true });
    // 8 - 1 (no Exert) + 1 (outnumbered) against 7 + 1.
    expect(contest()).toMatchObject({ kind: "chase", won: true });
    dice.push(8, 7);
    await rollChase({ plan: "0", slowest: "party", useTurn: true });
    expect(contest().won).toBe(false);
  });
});
