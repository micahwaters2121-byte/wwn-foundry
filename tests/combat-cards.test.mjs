import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { addActor, chat, dice, settle, useStrings, warnings } from "./fake-world.mjs";

useStrings(JSON.parse(readFileSync("lang/en.json", "utf8")));
const { CharacterData } = await import("../module/data/actor-character.mjs");
const { NpcData } = await import("../module/data/actor-npc.mjs");
Object.assign(CONFIG.Actor.dataModels, { character: CharacterData, npc: NpcData });
CONFIG.WWN = (await import("../module/config.mjs")).WWN;
const { WwnActor } = await import("../module/documents/actor.mjs");
CONFIG.Actor.documentClass = WwnActor;
Object.assign(globalThis.canvas ??= {}, { tokens: { controlled: [], placeables: [] } });
for (const key of ["autoApplyDamage", "slowHealing", "maimingWounds", "moreStrain", "slowMagic", "pacifistMagic"]) {
  game.settings.register("wwn-auto", key, { default: false });
}
foundry.applications.ux.TextEditor = { implementation: { enrichHTML: async s => s } };
Roll.validate = () => true;
Roll.replaceFormulaData = (formula, data) => formula.replace(/@(\w+)/g, (m, k) => data[k] ?? 0);
let ids = 0;
ChatMessage.create = async data => {
  const message = {
    id: `c${++ids}`, ...data,
    getFlag(scope, key) { return this.flags?.[scope]?.[key]; },
    // A slow server: two changes at once would read the same old card.
    async update(change) {
      await settle();
      for (const [path, value] of Object.entries(change)) {
        if (path.startsWith("flags.")) this.flags["wwn-auto"][path.split(".")[2]] = JSON.parse(JSON.stringify(value));
        else this[path] = value;
      }
    }
  };
  chat.push(message);
  return message;
};

const { applyAttackDamage, rollAttack, veteransLuck } = await import("../module/combat/attack-card.mjs");
const { applyDamage, postSpellCard } = await import("../module/combat/spell-card.mjs");
const { postNotice } = await import("../module/combat/check-card.mjs");
const { runCombatAction } = await import("../module/combat/actions.mjs");
const { WwnCombat } = await (async () => {
  globalThis.Combat = class {};
  return import("../module/combat/combat.mjs");
})();
const { firstAid, recordFrailty } = await import("../module/character/healing.mjs");
const { actorActions } = await import("../module/integrations/hud-actions.mjs");
const { registerUnbroken } = await import("../module/heroic.mjs");
registerUnbroken();
game.settings.register("wwn-auto", "initiativeMode", { default: "group" });

const focus = (name, level = 1) => ({ type: "focus", name, system: { level, rules: [], modifiers: [], modChoices: [] } });
const skill = (name, level) => ({ type: "skill", name, system: { level } });
const cls = (name, archetype, partial = false) => ({ type: "class", name, system: { archetype, partial, progression: [], effortSkill: "", effortAttributes: "", spellsPerLevel: [] } });
const pc = (items = [], system = {}, name = "Ada") => addActor({ type: "character", name, items, system: { hp: { value: 10, max: 10 }, ...system } });
const npc = (system = {}) => addActor({ type: "npc", name: "Rat", system: { hp: { value: 10, max: 10 }, ac: 20, ...system } });
const target = (...actors) => { game.user.targets = new Set(actors.map(actor => ({ name: actor.name, actor, document: { uuid: `T.${actor.id}` } }))); };
const attack = (actor, opts = {}) => rollAttack({ actor, label: "x", hitBonus: 0, damageFormula: "1d6", ...opts });
const rows = (message, kind = "attack") => message.getFlag("wwn-auto", kind).targets;

beforeEach(() => { chat.length = 0; dice.length = 0; warnings.length = 0; target(); });

describe("attack cards", () => {
  it("keep both results when two targets are hurt at once, and hurt nobody twice", async () => {
    const [a, b] = [npc({ ac: 10 }), npc({ ac: 10 })];
    target(a, b);
    dice.push(15, 4);
    const card = await attack(pc());
    await Promise.all([0, 1, 0].map(index => applyAttackDamage(card, [{ index }])));
    expect([a.system.hp.value, b.system.hp.value]).toEqual([6, 6]);
    expect(rows(card).map(t => t.applied.amount)).toEqual([4, 4]);
    await Promise.all([0, 0, 1].map(index => applyAttackDamage(card, [{ index, undo: true }])));
    expect([a.system.hp.value, b.system.hp.value]).toEqual([10, 10]);
  });

  it("let Veteran's Luck change a hit that was already applied", async () => {
    const ada = pc([cls("Warrior", "warrior")]);
    target(ada);
    dice.push(15, 4);
    const card = await attack(npc());
    await Promise.all([applyAttackDamage(card, [{ index: 0 }]), veteransLuck(card, 0)]);
    expect(ada.system.hp.value).toBe(10);
    expect(rows(card)[0]).toMatchObject({ hit: false, applied: null });
  });

  it("swarm past AC, shields and Close Combatant but not Total Defense", async () => {
    const shield = { type: "armor", name: "Shield", system: { category: "shield", ac: 13, location: "readied" } };
    const [a, b] = [pc([shield, focus("Close Combatant")]), npc()];
    b.statuses = new Set(["wwn-total-defense"]);
    const opts = { shock: { value: 2, ac: 5 } };
    target(a, b);
    dice.push(2, 4, 2, 4);
    expect(rows(await attack(pc(), { ...opts, swarm: true })).map(t => t.damage)).toEqual([2, 0]);
    expect(rows(await attack(pc(), { ...opts, shockAnyAC: true })).map(t => t.damage)).toEqual([0, 0]);
  });

  it("keep Unarmed Combatant's damage on a miss, and drop it on a hit", async () => {
    const ada = pc([cls("Warrior", "warrior")]);
    target(ada);
    dice.push(18, 4, 3);
    const card = await attack(npc(), { missDamage: "1d6" });
    await veteransLuck(card, 0);
    expect(rows(card)[0]).toMatchObject({ hit: false, damage: 3, missHit: 3 });
  });

  it("count Total Defense in a creature's AC", async () => {
    const rat = npc({ ac: 12, bonuses: { ac: 2 } });
    target(rat);
    expect(rows(await attack(pc()))[0].ac).toBe(14);
  });

  it("kill the Mortally Wounded, and undo it", async () => {
    const ada = pc([], { hp: { value: 0, max: 10 } });
    ada.statuses = new Set(["mortallyWounded"]);
    target(ada);
    dice.push(20, 4);
    const card = await attack(npc());
    await applyAttackDamage(card, [{ index: 0 }]);
    expect([...ada.statuses]).toEqual(["dead"]);
    await applyAttackDamage(card, [{ index: 0, undo: true }]);
    expect([...ada.statuses]).toEqual(["mortallyWounded"]);
  });

  it("stop at 1 HP for Die Hard 2 once a day, and give the day back on undo", async () => {
    const ada = pc([focus("Die Hard", 2)], { hp: { value: 3, max: 10 } });
    target(ada);
    dice.push(20, 6);
    const card = await attack(npc());
    await applyAttackDamage(card, [{ index: 0 }]);
    expect(ada.system.hp.value).toBe(1);
    await applyAttackDamage(card, [{ index: 0, undo: true }]);
    expect(ada.system.hp.value).toBe(3);
    expect(ada.getFlag("wwn-auto", "dieHardUsed")).toBeUndefined();
    await ada.setFlag("wwn-auto", "dieHardUsed", true);
    await applyAttackDamage(card, [{ index: 0 }]);
    expect(ada.system.hp.value).toBe(0);
    await ada.rest();
    expect(ada.getFlag("wwn-auto", "dieHardUsed")).toBeUndefined();
  });

  it("take back a lone recovery with the blow that caused it", async () => {
    const ada = pc([focus("Die Hard")], { hp: { value: 3, max: 10 } });
    target(ada);
    dice.push(20, 6);
    const card = await attack(npc());
    await applyAttackDamage(card, [{ index: 0 }]);
    await ada.update({ "system.hp.value": 1, "system.frail": true });
    await applyAttackDamage(card, [{ index: 0, undo: true }]);
    expect(ada.system).toMatchObject({ hp: { value: 3 }, frail: false });
  });
});

describe("spell cards", () => {
  const spell = (system, type = "spell") => ({ name: "Bolt", type, uuid: "Item.bolt", system });

  it("give listeners the targeted tokens", async () => {
    const seen = [];
    const id = Hooks.on("wwn.spell", data => seen.push(data));
    target(npc());
    await postSpellCard(pc(), spell({ damage: "1d6" }));
    Hooks.off("wwn.spell", id);
    expect(seen[0].targets[0].document.uuid).toMatch(/^T\./);
  });

  it("add Killing Blow to a Warrior's spell but not to Heroic Fray", async () => {
    const ada = pc([cls("Warrior", "warrior")], { level: 3 });
    dice.push(3, 3);
    expect((await postSpellCard(ada, spell({ damage: "1d6" }))).getFlag("wwn-auto", "spell").damage.total).toBe(5);
    expect((await postSpellCard(ada, spell({ damage: "1d6" }), [], { noBonus: true })).getFlag("wwn-auto", "spell").damage.total).toBe(3);
  });

  it("let Lucky turn a deadly spell aside, and hurt two targets at once", async () => {
    const [lucky, rat] = [pc([focus("Lucky")], { hp: { value: 3, max: 10 } }), npc()];
    target(lucky, rat);
    dice.push(5);
    const card = await postSpellCard(pc(), spell({ damage: "1d6" }));
    await Promise.all([applyDamage(card, 0), applyDamage(card, 1), applyDamage(card, 1)]);
    expect([lucky.system.hp.value, rat.system.hp.value]).toEqual([3, 5]);
    await applyDamage(card, 0, true);
    await applyDamage(card, 0);
    expect(lucky.system.hp.value).toBe(0);
  });

  it("read back what Unbroken saved, for Undo", async () => {
    const ada = pc([{ type: "heroic", name: "Heroic", system: { kind: "warrior" } }], { hp: { value: 4, max: 10 } });
    target(ada);
    dice.push(6);
    const card = await postSpellCard(npc(), spell({ damage: "1d6" }));
    await applyDamage(card, 0);
    expect(ada.system.hp.value).toBe(1);
    await applyDamage(card, 0, true);
    expect(ada.system.hp.value).toBe(4);
  });

  it("post arts that heal: Strain, no more than the maximum, no Frailty, and Undo", async () => {
    const ada = pc([{ type: "art", name: "Mend", system: { tradition: "Healer", effort: "none", damage: "1d6 + @half", healing: true, strain: 1 } }], { level: 3 });
    const bob = pc([], { hp: { value: 5, max: 10 }, frail: true }, "Bob");
    target(bob);
    dice.push(6);
    const card = await ada.useArt(ada.items[0].id, { prompt: false });
    await applyDamage(card, 0);
    expect(bob.system).toMatchObject({ hp: { value: 10 }, strain: { value: 1 }, frail: false });
    await applyDamage(card, 0, true);
    expect(bob.system).toMatchObject({ hp: { value: 5 }, strain: { value: 0 }, frail: true });
    await bob.update({ "system.strain.value": 10 });
    await applyDamage(card, 0);
    expect(bob.system.hp.value).toBe(5);
    expect(warnings).toHaveLength(1);
  });
});

describe("care for the wounded", () => {
  it("first aid heals for one Strain, with -1 unskilled, and leaves Frailty", async () => {
    const bob = pc([], { hp: { value: 2, max: 10 }, frail: true });
    const card = await firstAid(pc(), bob);
    const { damage } = card.getFlag("wwn-auto", "spell");
    expect(damage.formula).toBe("1d6 - 1");
    dice.push(4);
    const skilled = await firstAid(pc([skill("Heal", 1)]), bob);
    await applyDamage(skilled, 0);
    expect(bob.system).toMatchObject({ hp: { value: 7 }, strain: { value: 1 }, frail: true });
    expect((await firstAid(pc([skill("Heal", 1), focus("Gifted Chirurgeon")]), bob)).getFlag("wwn-auto", "spell").damage.formula).toBe("2 * (1d6 + 1)");
  });

  it("allows one try at each Frailty", async () => {
    const bob = pc([], { frail: true });
    await recordFrailty({ treatsFrailty: bob.uuid, success: false });
    await recordFrailty({ treatsFrailty: bob.uuid, success: true });
    expect(bob.system.frail).toBe(true);
    await bob.unsetFlag("wwn-auto", "frailTreated");
    await recordFrailty({ treatsFrailty: bob.uuid, success: true });
    expect(bob.system.frail).toBe(false);
  });
});

describe("actions", () => {
  const sword = (extra = {}) => ({ type: "weapon", name: "Sword", system: { skill: "stab", damage: "1d8", attributes: ["str"], traits: [], shock: { value: 2, ac: 13 }, location: "readied", ...extra } });

  it("dual wield for -1 to hit and +2 damage but not Shock", async () => {
    const ada = pc([sword(), skill("Stab", 1)]);
    const data = (await runCombatAction(ada, "melee", { weapon: ada.items[0], dualWield: true })).getFlag("wwn-auto", "attack");
    expect(data.damage.formula).toBe("1d8 + 0 + 2");
    expect(data.shockBonus).toBe(0);
    const plain = await runCombatAction(ada, "melee", { weapon: ada.items[0] });
    expect(plain.getFlag("wwn-auto", "attack").damage.formula).toBe("1d8 + 0");
  });

  it("refuse a bow with a foe in reach, also as a snap attack", async () => {
    const ada = pc([sword({ skill: "shoot", traits: ["2H"], range: { normal: 100, max: 600 } })]);
    expect(await runCombatAction(ada, "ranged", { weapon: ada.items[0], inMelee: true })).toBeNull();
    expect(await runCombatAction(ada, "snap", { weapon: ada.items[0], inMelee: true })).toBeNull();
    expect(warnings).toHaveLength(2);
  });

  it("make effects in the current data shape", async () => {
    const made = [];
    const ada = pc();
    ada.createEmbeddedDocuments = async (type, list) => { made.push(...list); return list; };
    await runCombatAction(ada, "totalDefense");
    expect(made[0]).toMatchObject({ system: { changes: [{ key: "system.bonuses.ac", type: "add", value: 2 }] }, duration: { value: 1, units: "rounds" } });
  });
});

describe("characters", () => {
  it("use the better of Stab and Shoot to throw, and crossbows untrained", () => {
    const weapon = system => ({ system: { damage: "1d4", attributes: ["dex"], traits: ["T"], ...system } });
    const ada = pc([skill("Shoot", 2)]);
    expect(ada.attackParts(weapon({ skill: "stab" }), { thrown: true }).skillLevel).toBe(2);
    expect(ada.attackParts(weapon({ skill: "stab" })).skillLevel).toBe(-1);
    const bow = { ...weapon({ skill: "shoot", traits: ["2H"] }), name: "Crossbow" };
    expect(pc().attackParts(bow).hit).toBe(0);
    expect(pc().attackParts({ ...bow, name: "Bow" }).hit).toBe(-2);
  });

  it("have a natural AC from a class rule only without armor", () => {
    const art = { type: "art", name: "Style", system: { rules: [{ key: "naturalAC", value: 13, text: "half", minLevel: 1 }] } };
    const shield = { type: "armor", name: "Shield", system: { category: "shield", ac: 13, location: "readied" } };
    expect(pc([art], { level: 4 }).system.ac).toBe(15);
    expect(pc([art, shield], { level: 4 }).system.ac).toBe(13);
  });

  it("turn the first failed save against magic into a success with Nullifier", async () => {
    const ada = pc([focus("Nullifier")]);
    dice.push(1, 1);
    const save = async () => (await ada.rollSave("mental", { spellMessage: "x" })).getFlag("wwn-auto", "check").success;
    expect([await save(), await save()]).toEqual([true, false]);
  });

  it("get once-per-scene uses back with a night's rest", async () => {
    const ada = pc();
    await ada.setFlag("wwn-auto", "veteransLuck", true);
    await ada.rest();
    expect(ada.getFlag("wwn-auto", "veteransLuck")).toBeUndefined();
  });

  it("offer Heroic Experts Legendary Expertise in place of the Masterful reroll", async () => {
    const expert = [cls("Expert", "expert"), skill("Know", 1)];
    const check = async items => {
      const ada = pc(items);
      return (await ada.rollSkill(ada.items.find(i => i.type === "skill").id, { prompt: false })).getFlag("wwn-auto", "check");
    };
    expect((await check(expert)).reroll).toBeTruthy();
    const heroic = await check([...expert, { type: "heroic", name: "Heroic", system: { kind: "expert" } }]);
    expect(heroic.reroll).toBeUndefined();
    expect(heroic.legendary).toBeTruthy();
  });
});

describe("side initiative", () => {
  it("puts only the Alert hero ahead of the side", async () => {
    const combat = new WwnCombat();
    const member = (id, actor) => ({ id, actor, initiative: null, token: { disposition: 1 } });
    const list = [member("a", pc([focus("Alert", 2)])), member("b", pc())];
    combat.combatants = Object.assign(list, { get: id => list.find(c => c.id === id) });
    let updates;
    combat.updateEmbeddedDocuments = async (type, changes) => { updates = changes; };
    Roll.prototype.toMessage = async () => {};
    dice.push(3);
    await combat.rollInitiative(["a", "b"]);
    const [a, b] = updates.map(u => u.initiative);
    expect(b).toBeCloseTo(4.01);
    expect(a - b).toBe(50);
  });
});

describe("creatures without attacks", () => {
  it("show no stat-line attack in the HUD", () => {
    const weapons = system => actorActions(Object.assign(npc(system), { allApplicableEffects: () => [] })).weapons;
    expect(weapons({ attacks: 1 })).toHaveLength(1);
    expect(weapons({ attacks: 0 })).toHaveLength(0);
  });
});

describe("notices", () => {
  it("escape the label", async () => {
    expect((await postNotice({ actor: pc(), label: "<img>" })).content).not.toContain("<img>");
  });
});
