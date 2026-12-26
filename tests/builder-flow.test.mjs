/** Finishing the builder, casting with spell points, and projects as time passes, in a pretend world. */
import { beforeEach, describe, expect, it } from "vitest";
import { addActor, chat, dice, settle, warnings } from "./fake-world.mjs";

const { CharacterData } = await import("../module/data/actor-character.mjs");
const items = await import("../module/data/items.mjs");
const { WwnActor } = await import("../module/documents/actor.mjs");
Object.assign(CONFIG.Actor.dataModels, { character: CharacterData });
Object.assign(CONFIG.Item.dataModels, {
  class: items.ClassData, focus: items.FocusData, art: items.ArtData, spell: items.SpellData, skill: items.SkillData, weapon: items.WeaponData, armor: items.ArmorData, gear: items.GearData
});
CONFIG.Actor.documentClass = WwnActor;
CONFIG.WWN = (await import("../module/config.mjs")).WWN;
foundry.utils.isEmpty = o => !Object.keys(o).length;
foundry.utils.mergeObject = (a, b) => {
  for (const [k, v] of Object.entries(b)) a[k] = v && typeof v === "object" && !Array.isArray(v) ? foundry.utils.mergeObject(a[k] ?? {}, v) : v;
  return a;
};
for (const [key, value] of Object.entries({ optionalContent: {}, originFoci: {}, magicLevel: "normal" })) game.settings.register("wwn-auto", key, { default: value });
game.settings.register("wwn-auto", "xpTrack", { default: "fast" });
foundry.applications.api.DialogV2.prompt = async () => answers.shift() ?? null;
const answers = [];
const { WwnAdvancement } = await import("../module/builder/advancement-app.mjs");
const { applyBuild } = await import("../module/builder/builder-app.mjs");
const { initialState } = await import("../module/builder/state.mjs");
const projects = await import("../module/character/projects.mjs");
projects.registerProjectTime();

const worldItem = (type, name, system = {}, flags = {}) => {
  const Model = CONFIG.Item.dataModels[type];
  const data = { type, name, img: "", flags, system: new Model(system).toObject() };
  const doc = {
    ...data, uuid: `Item.${type}-${name}`, system: new Model(system), effects: { size: 0 }, getFlag: (s, k) => flags[s]?.[k],
    toObject: () => JSON.parse(JSON.stringify(data))
  };
  game.items.push(doc);
  return doc;
};
const project = (kind, data, over = {}) => ({
  id: kind, name: kind, kind, state: "active", daysDone: 0, daysNeeded: 10, baseDays: 10, difficulty: 0, bonus: 0, retryBonus: 0, skill: "Craft", attributes: ["int"],
  flaws: [], data, ...over
});

beforeEach(() => {
  for (const list of [game.actors, game.items, chat, dice, warnings]) list.length = 0;
});

describe("finishing the builder", () => {
  it("starts advancement, casts and Effort afresh, and sets the picked Effort skill", async () => {
    const cls = worldItem("class", "Partial Monk", { partial: true, archetype: "mage", artTradition: "Monk", effortFromBonus: true, bonusSkill: "Exert or Know" });
    const teach = worldItem("focus", "Scholar", { grantsTradition: true });
    const sage = worldItem("class", "Partial Sage", { partial: true, archetype: "mage", spellcaster: true, artTradition: "Sage", grantedArts: "First Lesson" });
    worldItem("art", "First Lesson (Sage)", { tradition: "Sage", effort: "scene" });
    const actor = addActor({
      type: "character", name: "Old",
      system: {
        level: 5, spellsCast: 3, effort: { day: 1, pools: { monk: { scene: 1, day: 1, indefinite: 0 } } },
        advancement: { skillPoints: 4, expertPoints: 1, attributeBoosts: 2, focusPicks: 1, spellPicks: 2, artPicks: { monk: 2 }, spellClasses: { monk: 1 } }
      }
    });
    const state = {
      ...initialState(), name: "New", hp: 4, skillChoices: { class0: "Know" },
      attributes: { method: "array", assign: { str: 14, dex: 12, con: 11, int: 10, wis: 9, cha: 7 } },
      classes: [{ uuid: cls.uuid, name: cls.name, ...cls.system.toObject() }],
      foci: [{ uuid: teach.uuid, name: "Scholar", levels: 1, grantsTradition: true, tradition: "Sage", training: { uuid: sage.uuid, name: sage.name, ...sage.system.toObject() } }]
    };
    await applyBuild(actor, state, ["Exert", "Know", "Magic"]);
    expect(actor.system.advancement).toEqual({
      skillPoints: 0, expertPoints: 0, attributeBoosts: 0, focusPicks: 0, spellPicks: 0, artPicks: { monk: 0 }, spellClasses: { monk: 0 }
    });
    expect(actor.system).toMatchObject({ level: 1, spellsCast: 0 });
    expect(actor.items.find(i => i.type === "class").system.effortSkill).toBe("Know");
    expect(actor.items.find(i => i.type === "art").name).toBe("First Lesson (Sage)");
    // Its own pool: the Magic skill, but at least 1.
    expect(actor.system.effortPools.map(p => [p.key, p.max, p.available])).toEqual([["monk", 1, 1], ["sage", 1, 1]]);
  });
});

describe("advancement", () => {
  const press = (app, action, data = {}) => WwnAdvancement.DEFAULT_OPTIONS.actions[action].call(app, null, { closest: () => ({ dataset: data }), dataset: data });
  const open = actor => Object.assign(new WwnAdvancement(actor), { render() {} });

  it("ties a level's spells to the class two partial Mages choose", async () => {
    const caster = (name, tradition, spellsPerLevel) => ({
      type: "class", name: `Partial ${name}`, system: { archetype: "mage", partial: true, spellcaster: true, tradition, artTradition: name, spellsPerLevel }
    });
    const actor = addActor({
      type: "character", name: "Two", system: { level: 1, xp: 3, hp: { value: 2, max: 2 }, attributes: { con: { value: 10 } } },
      items: [caster("High Mage", "High Magic", 2), caster("Elementalist", "High Magic, Elementalist", 1)]
    });
    const fire = worldItem("spell", "Fire", { level: 1, tradition: "Elementalist" });
    const light = worldItem("spell", "Light", { level: 1, tradition: "High Magic" });
    const app = open(actor);
    await press(app, "levelUp");
    expect(actor.system.level).toBe(1); // Closing the question changes nothing.
    answers.push({ value: "high mage" });
    Roll.prototype.toMessage = async () => {};
    actor.items.forEach(i => { i.system.hitDieFloor = true; });
    await Promise.all([press(app, "levelUp"), press(app, "levelUp")]);
    expect(actor.system).toMatchObject({ level: 2, advancement: { spellPicks: 2, spellClasses: { "high mage": 2 } } });
    await press(app, "takeSpell", { uuid: fire.uuid });
    expect(actor.system.advancement.spellPicks).toBe(2);
    await Promise.all([press(app, "takeSpell", { uuid: light.uuid }), press(app, "takeSpell", { uuid: light.uuid })]);
    expect(actor.system.advancement).toMatchObject({ spellPicks: 1, spellClasses: { "high mage": 1 } });
    expect(actor.items.filter(i => i.type === "spell").map(i => i.name)).toEqual(["Light"]);
  });

  it("teaches a tradition's arts with the focus for it", async () => {
    const sage = worldItem("class", "Sage", { archetype: "mage", spellcaster: true, artTradition: "Sage", grantedArts: "First Lesson", artPicks: 1 });
    worldItem("art", "First Lesson (Sage)", { tradition: "Sage" });
    const focus = worldItem("focus", "Scholar", { grantsTradition: true });
    const actor = addActor({
      type: "character", name: "Student", system: { level: 2, advancement: { focusPicks: 1 } },
      items: [{ type: "class", name: "Channeler", system: { archetype: "mage", spellcaster: true, casting: "points" } }, { type: "skill", name: "Magic", system: { level: 2 } }]
    });
    answers.push({ value: sage.uuid });
    await press(open(actor), "takeFocus", { uuid: focus.uuid });
    expect(actor.items.find(i => i.type === "focus").system.tradition).toBe("Sage");
    expect(actor.items.find(i => i.type === "art").name).toBe("First Lesson (Sage)");
    expect(actor.system.advancement).toMatchObject({ focusPicks: 0, artPicks: { sage: 1 } });
    expect(actor.system.effortPools.map(p => [p.key, p.max])).toEqual([["sage", 2]]);
  });
});

describe("casting with spell points", () => {
  it("spends the spell's level, and stops when there are too few", async () => {
    const castingTable = Array.from({ length: 10 }, (_, i) => ({ points: i + 1, prepared: i + 2 }));
    const actor = addActor({
      type: "character", name: "Caster",
      system: { level: 3, attributes: { int: { value: 14 } } },
      items: [
        { type: "class", name: "Channeler", system: { archetype: "mage", spellcaster: true, casting: "points", castingTable } },
        { type: "spell", name: "Big", system: { level: 2, prepared: true } }
      ]
    });
    actor.items[1].effects = [];
    expect(actor.system.casting).toMatchObject({ points: true, max: 4, left: 4, prepared: 5, maxLevel: 2 });
    await actor.update({ "system.spellsCast": 3 });
    await actor.castSpell(actor.items[1].id);
    expect(warnings).toEqual(["WWN.Spell.noPoints"]);
    expect(actor.system.spellsCast).toBe(3);
  });
});

describe("projects", () => {
  it("count every hour when time passes twice at once", async () => {
    const actor = addActor({ type: "character", name: "Smith", system: { projects: [project("custom", {})] } });
    game.wwn = { time: {} };
    Hooks.callAll("wwn.timePassed", { seconds: 86400 });
    Hooks.callAll("wwn.timePassed", { seconds: 2 * 86400 });
    await settle();
    expect(actor.system.projects[0].daysDone).toBe(3);
  });
  it("make whole bundles", async () => {
    const arrows = worldItem("gear", "Arrows, 20", { quantity: 20 });
    const actor = addActor({ type: "character", name: "Fletcher", system: { projects: [project("mundane", { sourceUuid: arrows.uuid, quantity: 2 }, { daysDone: 10 })] } });
    await projects.finishProject(actor, "mundane");
    expect(actor.items[0].system.quantity).toBe(40);
  });
  it("never raise armor by more than +3, and never fail an Artisan's masterwork", async () => {
    const tailored = worldItem("weapon", "Tailored", {}, { "wwn-auto": { modification: { ac: 1 } } });
    const actor = addActor({
      type: "character", name: "Armorer",
      items: [{ type: "armor", name: "Mail +3", system: { ac: 18 } }, { type: "focus", name: "Artisan", system: { level: 2 } }]
    });
    await actor.update({ "system.projects": [
      project("modification", { targetId: actor.items[0].id, modUuid: tailored.uuid, modName: "Tailored", noMaintenance: true }, { daysDone: 10 }),
      project("mundane", { masterwork: true }, { daysDone: 10, difficulty: 10 })
    ] });
    await projects.finishProject(actor, "modification");
    expect(actor.items[0].system.ac).toBe(18);
    expect(actor.items[0].getFlag("wwn-auto", "modifications")).toEqual([{ name: "Tailored", uuid: tailored.uuid, noMaintenance: true }]);
    dice.push(2);
    await projects.finishProject(actor, "mundane");
    expect(actor.items.at(-1).flags["wwn-auto"].masterwork).toBe(true);
    expect(dice).toHaveLength(1);
  });
});
