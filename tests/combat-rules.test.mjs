import { describe, expect, it } from "vitest";
import { activeRules, armorCheckPenalty, classAttackBonus, topRule } from "../module/rules/effects.mjs";
import {
  armoredCasting, attackAdjustments, canDualWield, canTakeFocus, meleeRangePenalty, naturalArmor, skillDice, specialistSkills,
  unarmedMissDamage, unarmedRules
} from "../module/rules/foci.mjs";
import { saveSucceeds } from "../module/rules/checks.mjs";
import { savesMade } from "../module/rules/gritty.mjs";
import { instinctKind } from "../module/rules/morale.mjs";

const rule = (key, value = 0, text = "", minLevel = 1) => ({ key, value, text, minLevel });
const weapon = (skill, ...traits) => ({ system: { skill, traits: new Set(traits) } });

describe("saves", () => {
  it("fail on a natural 1 whatever the bonus", () => {
    expect(saveSucceeds(3, 2, 1)).toBe(false);
    expect(savesMade([1, 1, 5], 1)).toBe(1);
  });
});

describe("combat foci", () => {
  const skills = { punch: 1, stab: 2, shoot: 1 };
  it("keeps Armsmaster off unarmed attacks", () => {
    expect(attackAdjustments({ foci: { armsmaster: 2 }, skill: "punch", skills })).toMatchObject({ hit: 0, damage: 0, shock: 0, shockAnyAC: false });
  });
  it("gives a thrown weapon Armsmaster or Deadeye, not both", () => {
    const foci = { armsmaster: 1, deadeye: 1 };
    expect(attackAdjustments({ foci, skill: "stab", thrown: true, skills }).damage).toBe(2);
    expect(attackAdjustments({ foci, skill: "stab", thrown: true, skills: { stab: 0, shoot: 3 } })).toMatchObject({ damage: 3, notes: ["deadeye"] });
    expect(attackAdjustments({ foci: { armsmaster: 1 }, skill: "shoot", ranged: true, thrown: true, skills }).damage).toBe(2);
    expect(attackAdjustments({ foci: { armsmaster: 1 }, skill: "shoot", ranged: true, skills }).damage).toBe(0);
  });
  it("hinders ranged attacks with a foe in reach", () => {
    const bow = { ranged: true, twoHanded: true };
    expect(meleeRangePenalty({}, {})).toBe(0);
    expect(meleeRangePenalty({}, { ranged: true })).toBe(-4);
    expect(meleeRangePenalty({}, bow)).toBeNull();
    expect(meleeRangePenalty({ deadeye: 1 }, bow)).toBe(-4);
    expect(meleeRangePenalty({ deadeye: 2 }, bow)).toBe(0);
    expect(meleeRangePenalty({ "close-combatant": 1 }, { thrown: true, small: true })).toBe(0);
    expect(meleeRangePenalty({ "close-combatant": 1 }, { thrown: true })).toBe(-4);
  });
  it("lets Stab-1 wield two one-handed weapons", () => {
    expect(canDualWield(1, weapon("stab"))).toBe(true);
    expect(canDualWield(0, weapon("stab"))).toBe(false);
    expect(canDualWield(2, weapon("stab", "2H"))).toBe(false);
    expect(canDualWield(2, weapon("punch"))).toBe(false);
  });
  it("counts only Specialist, at its own level for each skill", () => {
    const focus = (name, skill, level) => ({ type: "focus", name, system: { skill, level } });
    const skilled = specialistSkills([focus("Specialist", "Sneak", 2), focus("Specialist", "Know", 1), focus("Impostor", "Perform", 1)]);
    const dice = name => skillDice({ specialist: 2, impostor: 1 }, name, skilled);
    expect([dice("Sneak"), dice("Know"), dice("Perform")]).toEqual(["4d6kh2", "3d6kh2", "2d6"]);
  });
  it("stops casting in armor without Encumbrance", () => {
    expect(armoredCasting({}, { encumbrance: 0, worn: true })).toBe("armor");
    expect(armoredCasting({ "armored-magic": 1 }, { encumbrance: 0, worn: true })).toBe("ok");
  });
});

describe("who can take a focus", () => {
  const mage = [{ archetype: "mage", name: "Partial Healer" }];
  it("bars an archetype, or needs a class or a low attribute", () => {
    expect(canTakeFocus({ system: { excludes: "mage" } }, { classes: mage })).toBe(false);
    expect(canTakeFocus({ system: { excludes: "mage" } }, { classes: [{ archetype: "expert", name: "Expert" }] })).toBe(true);
    expect(canTakeFocus({ system: { requiresClass: "Healer" } }, { classes: mage })).toBe(true);
    expect(canTakeFocus({ system: { requiresClass: "Vowed" } }, { classes: mage })).toBe(false);
    expect(canTakeFocus({ system: { maxMod: -1 } }, { mods: { str: 0, dex: 1 } })).toBe(false);
    expect(canTakeFocus({ system: { maxMod: -1 } }, { mods: { str: -1, dex: 1 } })).toBe(true);
    expect(canTakeFocus({ system: { maxMod: -1 } }, {})).toBe(true);
  });
});

describe("class rules", () => {
  it("start at a character level on classes and arts", () => {
    const art = { type: "art", name: "x", system: { rules: [rule("unarmedDamage", 0, "1d6"), rule("unarmedDamage", 0, "1d10", 5)] } };
    expect(activeRules([art], 4)).toHaveLength(1);
    expect(topRule(activeRules([art], 5), "unarmedDamage").text).toBe("1d10");
    expect(topRule([], "unarmedDamage")).toBeNull();
  });
  it("replace Unarmed Combatant's damage and Shock", () => {
    const unarmed = unarmedRules([rule("unarmedDamage", 0, "1d8", 3), rule("unarmedShock", 2, "15", 2)]);
    const adj = attackAdjustments({ foci: { "unarmed-combatant": 2 }, skill: "punch", skills: { punch: 4 }, unarmed });
    expect(adj).toMatchObject({ die: "1d8", unarmedShock: { value: 2, ac: 15 } });
    expect(unarmedMissDamage({ "unarmed-combatant": 2 }, "punch", unarmed)).toBeNull();
    expect(unarmedRules([])).toBeNull();
  });
  it("give a natural AC that armor or a shield takes away", () => {
    const rules = [rule("naturalAC", 13, "half")];
    expect(naturalArmor({}, 5, rules).natural).toBe(15);
    expect(naturalArmor({}, 5, rules, true).natural).toBeNull();
    expect(naturalArmor({}, 5, [rule("naturalAC", 12, "halfUp, armored")], true).natural).toBe(15);
    expect(naturalArmor({ "impervious-defense": 1 }, 5, rules).natural).toBe(18);
  });
  it("lift the attack bonus with named skills to an Expert's", () => {
    const rules = [rule("expertAttackWith", 0, "punch")];
    expect(classAttackBonus(rules, "punch", { attackBonus: 1, level: 7, bonus: 1 })).toBe(4);
    expect(classAttackBonus(rules, "punch", { attackBonus: 7, level: 7 })).toBe(7);
    expect(classAttackBonus(rules, "stab", { attackBonus: 1, level: 7 })).toBe(1);
  });
  it("hinder Sneak and Exert by armor", () => {
    const armor = (category, encumbrance) => ({ system: { category, encumbrance } });
    expect(armorCheckPenalty([], "Sneak", [armor("medium", 2)])).toBe(-2);
    expect(armorCheckPenalty([], "Exert", [armor("medium", 2)])).toBeCloseTo(0);
    expect(armorCheckPenalty([], "Exert", [armor("heavy", 3), armor("shield", 1)])).toBe(-3);
    expect(armorCheckPenalty([], "Notice", [armor("heavy", 3)])).toBe(0);
    expect(armorCheckPenalty([rule("noArmorPenalty", 0, "sneak, exert")], "Sneak", [armor("heavy", 3)])).toBe(0);
  });
});

describe("instinct", () => {
  it("knows otherworldly creatures from soldiers", () => {
    expect(["fiend", "outsider", "elemental", "plant", "aberration"].map(type => instinctKind({ type })))
      .toEqual(["arrogant", "arrogant", "automaton", "insect", "predator"]);
    expect(instinctKind({ name: "Elementalist", caster: true })).toBe("caster");
  });
});
