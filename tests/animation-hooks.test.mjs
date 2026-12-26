import { beforeEach, describe, expect, it } from "vitest";
import { addActor, settle } from "./fake-world.mjs";

CONFIG.WWN = (await import("../module/config.mjs")).WWN;
const { CharacterData } = await import("../module/data/actor-character.mjs");
const { NpcData } = await import("../module/data/actor-npc.mjs");
Object.assign(CONFIG.Actor.dataModels, { character: CharacterData, npc: NpcData });
const { rollAttack } = await import("../module/combat/attack-card.mjs");
const { databaseIndex, registerAnimationBridge } = await import("../module/animation/bridge.mjs");

/** Every effect played, as {file, at, to, missed}. */
let played;
globalThis.Sequence = class {
  effect() {
    const made = {};
    played.push(made);
    const chain = {
      file: f => { made.file = f; return chain; }, atLocation: t => { made.at = t.name; return chain; },
      stretchTo: t => { made.to = t.name; return chain; }, missed: m => { made.missed = m; return chain; },
      belowTokens: () => chain, scaleToObject: () => chain, fadeOut: () => chain
    };
    return chain;
  }
  sound() { return { file() {} }; }
  async play() {}
};
const db = { entries: {}, publicFlattenedEntriesAdvanced: [], entryExists: () => true };
globalThis.Sequencer = { Database: db };
globalThis.canvas = { tokens: { get: () => ({ name: "Ada" }) } };
game.modules = { get: () => ({ active: true }) };
game.messages = { contents: [] };
registerAnimationBridge();

const ada = addActor({ type: "character", name: "Ada" });
const wolf = addActor({ type: "npc", name: "Wolf", system: { ac: 12, hp: { value: 5, max: 5 } } });
const token = { name: "Wolf", actor: wolf, document: { uuid: "Token.wolf" } };
globalThis.fromUuid = async uuid => (uuid === "Token.wolf" ? { object: token } : null);
foundry.utils.fromUuidSync = () => null;

beforeEach(async () => { played = []; await game.settings.set("wwn-auto", "animateMisses", true); });

describe("attack animations", () => {
  const attack = async options => {
    await rollAttack({ actor: ada, label: "Sword", hitBonus: 0, damageFormula: "1d6", targetTokens: [token], ...options });
    await settle();
  };
  const miss = { hitBonus: 0, shockOnly: true };

  it("strikes the target on a hit", async () => {
    await attack({ autoHit: true });
    expect(played).toMatchObject([{ at: "Ada", to: "Wolf", missed: false }]);
  });
  it("goes wide on a miss, or stays away when misses aren't shown", async () => {
    await attack(miss);
    expect(played).toMatchObject([{ to: "Wolf", missed: true }]);
    played = [];
    await game.settings.set("wwn-auto", "animateMisses", false);
    await attack(miss);
    expect(played).toEqual([]);
  });
  it("still lands when a miss does Shock or other damage", async () => {
    await attack({ ...miss, shock: { value: 2, ac: 15 } });
    await attack({ ...miss, missDamage: "1d6" });
    expect(played.map(p => p.missed)).toEqual([false, false]);
  });
});

describe("spell and art animations", () => {
  const item = { name: "Fire bolt", flags: {} };
  it("reach the targets the hook passes on", async () => {
    Hooks.callAll("wwn.spell", { actor: ada, item, targets: [token] });
    await settle();
    expect(played.at(-1)).toMatchObject({ at: "Ada", to: "Wolf" });
  });
  it("play on the caster without targets", async () => {
    Hooks.callAll("wwn.art", { actor: ada, item });
    await settle();
    expect(played.at(-1)).toMatchObject({ at: "Ada" });
    expect(played.some(p => p.to)).toBe(false);
  });
});

describe("the effect index", () => {
  it("picks up packs that register after it was first read", () => {
    expect(databaseIndex().effects).toEqual([]);
    db.entries.jb2a = {};
    db.publicFlattenedEntriesAdvanced.push({ path: "jb2a.arrow", file: "a.webm" });
    expect(databaseIndex().effects).toEqual(["jb2a.arrow"]);
    expect(databaseIndex()).toBe(databaseIndex());
    db.entries.psfx = {};
    db.publicFlattenedEntriesAdvanced.push({ path: "psfx.bow", file: "b.ogg", isAudio: true });
    expect(databaseIndex().sounds).toEqual(["psfx.bow"]);
  });
});
