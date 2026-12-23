import { describe, expect, it } from "vitest";
import {
  artFitsPick, artPicksByList, bonusSkillOptions, classSummary, hitDieBonus, levelUpMagic, startingFocusPicks
} from "../module/rules/builder.mjs";
import { raiseScores, resolveModifierEntries } from "../module/rules/attributes.mjs";
import { attackAdjustments, canTakeFocus, focusBonusSkill, singleLevel } from "../module/rules/foci.mjs";
import { allowedOptions, optionGroups } from "../module/rules/origins.mjs";
import { castsSlowly, classFitsMagic, focusFitsMagic, savesMade, slowHealingOutcome } from "../module/rules/gritty.mjs";
import { activeSteps, finalAttributes, initialState, resolveSkills, stepErrors, validClassChoice } from "../module/builder/state.mjs";

const partial = (name, archetype, extra = {}) => ({ uuid: name, name: `Partial ${name}`, partial: true, archetype, ...extra });
const art = (name, tradition, extra = {}) => ({ name: `${name} (${tradition})`, system: { tradition, ...extra } });

describe("optional rules", () => {
  const items = [{ name: "A", system: { option: "Styles" } }, { name: "B", system: {} }, { name: "C", system: { option: "Guns" } }];
  it("hide items until their rule is on", () => {
    expect(allowedOptions(items).map(i => i.name)).toEqual(["B"]);
    expect(allowedOptions(items, { Guns: true }).map(i => i.name)).toEqual(["B", "C"]);
  });
  it("are listed by name with what they add", () => {
    expect(optionGroups(items)).toEqual([{ name: "Guns", items: ["C"] }, { name: "Styles", items: ["A"] }]);
  });
});

describe("classes without their archetype's extras", () => {
  const singer = partial("Singer", "expert", { perks: false });
  const hunter = partial("Hunter", "warrior", { perks: false, excludes: "mage" });
  const warrior = partial("Warrior", "warrior");
  const mage = partial("Mage", "mage");
  it("bring no bonus Focus and no Warrior hit points", () => {
    expect(startingFocusPicks([singer, hunter])).toEqual({ any: 1, combat: 0, noncombat: 0 });
    expect(startingFocusPicks([warrior, hunter])).toEqual({ any: 1, combat: 1, noncombat: 0 });
    expect([hitDieBonus([hunter, singer]), hitDieBonus([warrior, hunter])]).toEqual([0, 2]);
  });
  it("may pair with the same archetype, but not with one they exclude", () => {
    expect(validClassChoice([warrior, hunter])).toBe(true);
    expect(validClassChoice([warrior, partial("Other", "warrior")])).toBe(false);
    expect(validClassChoice([hunter, mage])).toBe(false);
    expect(validClassChoice([singer, mage])).toBe(true);
    const sage = kind => partial(`Sage ${kind}`, "expert", { perks: false, artTradition: "Sage" });
    expect(validClassChoice([sage("a"), sage("b")])).toBe(false);
  });
  it("cannot be two Mages when magic is low", () => {
    const two = [mage, partial("Seer", "mage")];
    expect(validClassChoice(two)).toBe(true);
    expect(validClassChoice(two, { magicLevel: "low" })).toBe(false);
  });
});

describe("scheduled arts", () => {
  const witch = partial("Witch", "expert", {
    artTradition: "Hedge", artSchedule: [
      { level: 1, options: "Dread" }, { level: 2, options: "@hex" }, { level: 4, options: "Mender, @hex" }, { level: 6, options: "Skilled" }
    ]
  });
  it("gives named arts outright and asks for the rest", () => {
    expect(classSummary([witch])).toMatchObject({ grantedArts: ["Dread"], startingArts: 0 });
    expect(levelUpMagic([witch], 2)).toEqual({ spells: 0, arts: { "hedge|@hex": 1 }, gained: [] });
    expect(levelUpMagic([witch], 6)).toEqual({ spells: 0, arts: {}, gained: [{ name: "Skilled", list: "hedge" }] });
  });
  it("limits what each pick can take", () => {
    const key = Object.keys(levelUpMagic([witch], 4).arts)[0];
    expect(artFitsPick(art("Mender", "Hedge", { group: "general" }), key)).toBe(true);
    expect(artFitsPick(art("Sour Look", "Hedge", { group: "hex" }), key)).toBe(true);
    expect(artFitsPick(art("Bookish", "Hedge", { group: "general" }), key)).toBe(false);
    expect(artFitsPick(art("Mender", "Singer"), key)).toBe(false);
    expect(artFitsPick(art("Anything", "Hedge"), "hedge")).toBe(true);
  });
  it("adds first-level choices to the free picks", () => {
    const pact = partial("Pact", "mage", { artPicks: 1, artSchedule: [{ level: 1, options: "Blade, Bolt" }] });
    expect(artPicksByList([pact])).toEqual({ "pact|blade, bolt": 1, pact: 1 });
    const state = { ...initialState(), classes: [pact], arts: [{ uuid: "a", list: "pact" }] };
    expect(activeSteps(state)).toContain("magic");
    expect(stepErrors("magic", state)).toEqual(["WWN.Builder.error.arts"]);
    state.arts.push({ uuid: "b", list: "pact|blade, bolt" });
    expect(stepErrors("magic", state)).toEqual([]);
  });
});

describe("focus limits", () => {
  const style = { system: { requires: "warrior", exclusive: true, option: "Styles" } };
  it("need the archetype and allow one of a group", () => {
    const classes = [partial("Warrior", "warrior")];
    expect(canTakeFocus(style, { classes })).toBe(true);
    expect(canTakeFocus(style, { classes: [partial("Mage", "mage")] })).toBe(false);
    expect(canTakeFocus(style, { classes, foci: [{ exclusive: true, option: "Styles" }] })).toBe(false);
    expect(canTakeFocus(style, { classes, foci: [{ exclusive: true, option: "Other" }] })).toBe(true);
  });
  it("know a focus with one level from one with no text at all", () => {
    expect(singleLevel({ levels: { one: "<p>Text</p>", two: "" } })).toBe(true);
    expect(singleLevel({ levels: { one: "<p>Text</p>", two: "<p>More</p>" } })).toBe(false);
    expect(singleLevel({ levels: { one: "", two: "" } })).toBe(false);
  });
  it("change modifiers from the level they start at, and raise scores once", () => {
    const entries = [{ options: "wis", value: 1, limit: 2, minLevel: 2 }];
    expect(resolveModifierEntries(entries, [], 1)).toEqual([]);
    expect(resolveModifierEntries(entries, [], 2)).toEqual([{ attribute: "wis", value: 1, limit: 2 }]);
    const con = [{ options: "con", raiseTo: 14, raiseHigh: 18 }];
    expect([9, 14, 18].map(n => raiseScores({ con: n }, con).con)).toEqual([14, 18, 18]);
    const any = [{ options: "str, dex, con", raiseTo: 14, optional: true }];
    expect(raiseScores({ str: 8, dex: 16, con: 9 }, any, ["str"])).toEqual({ str: 14, dex: 16, con: 9 });
    expect(raiseScores({ str: 8, dex: 16, con: 9 }, any, [""])).toEqual({ str: 8, dex: 16, con: 9 });
    const state = { ...initialState(), foci: [{ modifiers: con, modChoices: [] }] };
    Object.assign(state.attributes, { method: "roll", rolled: [10, 10, 10, 10, 10, 10] });
    expect(finalAttributes(state).con).toBe(14);
  });
});

describe("skills", () => {
  it("offers everything but Magic", () => {
    expect(bonusSkillOptions("Any but Magic", ["Stab", "Know", "Magic"])).toEqual(["Stab", "Know"]);
    const state = { ...initialState(), foci: [{ name: "x", bonusSkill: "Lead; Any but Magic", levels: 1 }] };
    const { skills, pending } = resolveSkills(state, ["Stab", "Lead", "Magic"]);
    expect(skills).toEqual([{ name: "Lead", level: 0 }]);
    expect(pending[0].options).toEqual(["Stab", "Lead"]);
  });
  it("lets a class's combat skill stand in for Stab and Shoot", () => {
    const classes = [{ combatSkill: "Magic" }];
    expect(focusBonusSkill({ name: "Armsmaster", bonusSkill: "Stab" }, classes)).toBe("Stab or Magic");
    expect(focusBonusSkill({ name: "Alert", bonusSkill: "Notice" }, classes)).toBe("Notice");
    const skills = { stab: 0, magic: 2 };
    expect(attackAdjustments({ foci: { armsmaster: 1 }, skill: "magic", ranged: false, skills })).toMatchObject({ damage: 2, shock: 2 });
    expect(attackAdjustments({ foci: { deadeye: 1 }, skill: "magic", ranged: true, skills }).damage).toBe(2);
    expect(attackAdjustments({ foci: { deadeye: 1 }, skill: "magic", ranged: false, skills }).damage).toBe(0);
  });
});

describe("gritty rules", () => {
  it("reads three saves against the healing table", () => {
    expect([0, 1, 2, 3].map(n => slowHealingOutcome(n))).toEqual([
      { strain: 0, frail: null, dies: true }, { strain: 2, frail: "month", dies: false },
      { strain: 1, frail: "month", dies: false }, { strain: 0, frail: "week", dies: false }
    ]);
    expect(savesMade([14, 15, 20], 15)).toBe(2);
  });
  it("filters classes and foci by how much magic there is", () => {
    const cls = (name, archetype, isPartial) => ({ name, system: { archetype, partial: isPartial } });
    const list = [cls("High Mage", "mage", false), cls("Partial High Mage", "mage", true), cls("Partial Healer", "mage", true), cls("Warrior", "warrior", false)];
    const names = level => list.filter(c => classFitsMagic(c, level)).map(c => c.name);
    expect(names("normal")).toHaveLength(4);
    expect(names("low")).toEqual(["Partial High Mage", "Warrior"]);
    expect(names("none")).toEqual(["Warrior"]);
    expect(focusFitsMagic({ name: "Nullifier", system: {} }, "low")).toBe(true);
    expect(focusFitsMagic({ name: "Nullifier", system: {} }, "none")).toBe(false);
  });
  it("knows spells that are cast faster than a Main Action", () => {
    expect(castsSlowly("<p>A blast of fire.</p>")).toBe(true);
    expect(castsSlowly("This spell can be cast as an Instant action.")).toBe(false);
    expect(castsSlowly("The portal can be shut as an Instant action.")).toBe(true);
  });
});
