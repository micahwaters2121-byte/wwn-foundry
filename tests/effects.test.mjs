import { describe, expect, it } from "vitest";
import "./foundry-stub.mjs";
import {
  activeRules, attackAttributes, casterDamage, effectiveSkill, gearStrength, isWeightless, saveRuleBonuses, shockAfterResistance, weaponRules
} from "../module/rules/effects.mjs";
import { resolveAttack, isRangedWeapon } from "../module/rules/attack.mjs";
import { baseAttackBonus, encumbrance } from "../module/rules/derived.mjs";
import { nightsRest } from "../module/rules/checks.mjs";
const { CharacterData } = await import("../module/data/actor-character.mjs");

const rule = (key, value = 0, text = "", minLevel = 1) => ({ key, value, text, minLevel });
const focus = (level, ...rules) => ({ type: "focus", name: "Test", system: { level, rules, modifiers: [], modChoices: [] } });

describe("item rules", () => {
  it("apply from the item level they start at, and only from character options", () => {
    const list = [rule("move", 10), rule("move", 5, "", 2)];
    expect(activeRules([focus(1, ...list)])).toHaveLength(1);
    expect(activeRules([focus(2, ...list)])).toHaveLength(2);
    expect(activeRules([{ type: "gear", name: "x", system: { rules: list } }])).toEqual([]);
  });

  it("raise a skill to level-4 at most and leave untrained ones alone", () => {
    const rules = [rule("skillBonus", 1, "Magic")];
    expect([-1, 0, 3, 4].map(n => effectiveSkill(rules, "magic", n))).toEqual([-1, 1, 4, 4]);
    expect(effectiveSkill(rules, "Stab", 1)).toBe(1);
  });

  it("add to one save or to all", () => {
    expect(saveRuleBonuses([rule("save", 1, "all"), rule("save", -2, "mental")])).toEqual({ physical: 1, evasion: 1, mental: -1, luck: 1 });
  });

  it("change Strength for gear only", () => {
    const pack = [rule("strengthAtLeast", 18, "22")];
    expect([gearStrength(pack, 9), gearStrength(pack, 18)]).toEqual([18, 22]);
    expect(gearStrength([rule("strengthForGear", 4)], 12)).toBe(16);
  });

  it("change attacks by weapon name", () => {
    const rules = [rule("otherWeaponHit", -4, "bow"), rule("weaponHit", 1, "spear, pike"), rule("weaponDamage", 1, "spear, pike"), rule("rangedHit", -4)];
    expect(weaponRules(rules, "Large Bow", { ranged: true })).toEqual({ hit: -4, damage: 0 });
    expect(weaponRules(rules, "Light Spear")).toEqual({ hit: -3, damage: 1 });
    expect(attackAttributes([rule("attackWith", 0, "int, wis")], ["str"])).toEqual(["int", "wis"]);
    expect(attackAttributes([rule("attackAlsoWith", 0, "wis")], ["str"])).toEqual(["str", "wis"]);
  });

  it("make armor or weapons weigh nothing by category or name", () => {
    expect(isWeightless([rule("armorWeightless", 1, "heavy")], { type: "armor", system: { category: "heavy" } })).toBe(true);
    expect(isWeightless([rule("armorWeightless", 1, "heavy")], { type: "armor", system: { category: "light" } })).toBe(false);
    expect(isWeightless([rule("weaponWeightless", 1, "spear")], { type: "weapon", name: "Heavy Spear", system: {} })).toBe(true);
  });

  it("hurt casters by half the level, but not on top of Killing Blow", () => {
    expect(casterDamage([rule("casterDamage")], 5)).toBe(3);
    expect(casterDamage([rule("casterDamage")], 5, true)).toBe(0);
    expect(casterDamage([], 5)).toBe(0);
  });
});

describe("attacks against one target", () => {
  const blow = { targetAC: 15, damageTotal: 5, shock: { value: 2, ac: 15 }, shockBonus: 1 };
  it("adds a per-target bonus to damage and Shock", () => {
    expect(resolveAttack({ ...blow, hitTotal: 20, bonus: 3 }).damage).toBe(8);
    expect(resolveAttack({ ...blow, hitTotal: 2, bonus: 3 })).toEqual({ hit: false, damage: 6, shock: true });
  });
  it("reduces Shock taken to no less than 1", () => {
    expect(resolveAttack({ ...blow, hitTotal: 2, shockTaken: -1 }).damage).toBe(2);
    expect([shockAfterResistance(1, -1), shockAfterResistance(0, -1)]).toEqual([1, 0]);
  });
  it("counts Magic weapons with a range as ranged", () => {
    expect(isRangedWeapon({ skill: "magic", range: { max: 200 } })).toBe(true);
    expect(isRangedWeapon({ skill: "magic", range: { max: 0 } })).toBe(false);
    expect(isRangedWeapon({ skill: "stab", range: { max: 60 } })).toBe(false);
  });
});

describe("derived numbers", () => {
  it("adds move and Readied bonuses, and scales a lamed walk", () => {
    expect(encumbrance(10, 7, 0, { readied: 2, move: 10 })).toMatchObject({ readied: { value: 7, max: 7 }, move: 40 });
    expect(encumbrance(10, 0, 0, { moveFactor: 0.67 }).move).toBe(20);
    expect(encumbrance(4, 30, 0, { move: 10 }).move).toBe(0);
  });
  it("treats two partial Warrior classes as a full one", () => {
    const table = [{ level: 1, attackBonus: 1 }];
    expect([baseAttackBonus(6, [table, table], 2), baseAttackBonus(6, [table], 1)]).toEqual([6, 1]);
  });
  it("keeps permanent Strain through rest", () => {
    const base = { effort: {}, hp: { value: 1, max: 9 }, level: 1 };
    expect(nightsRest({ ...base, strain: 5, recovery: 3 }).strain).toBe(2);
    expect(nightsRest({ ...base, strain: 3, recovery: 3, permanent: 2 }).strain).toBe(2);
    expect(nightsRest({ ...base, strain: 1, permanent: 2 }).strain).toBe(1);
  });

  it("feeds rules into the character sheet's numbers", () => {
    const data = {
      attributes: Object.fromEntries(["str", "dex", "con", "int", "wis", "cha"].map(k => [k, { value: 14 }])),
      level: 2, strain: { value: 0 }, effort: { max: 0, scene: 0, day: 0, indefinite: 0, pools: {} },
      legate: { active: false, effort: 2 }, spellsCast: 0,
      bonuses: { ac: 0, attack: 0, saves: { physical: 0, evasion: 0, mental: 0, luck: 0 } }, currency: { cp: 0, sp: 0, gp: 0 },
      parent: { items: [
        focus(2, rule("armorBonus", 1, "heavy"), rule("armorBonus", 1, "heavy", 2), rule("armorWeightless", 1, "heavy"),
          rule("strainMax", 2), rule("save", 1, "all"), rule("skillBonus", 1, "Magic")),
        { type: "feature", name: "Wound", system: { rules: [rule("score", -2, "con"), rule("strainPermanent", 1)] } },
        { type: "armor", name: "Plate", system: { isPhysical: true, quantity: 1, encumbrance: 2, perItem: 1, ac: 18, category: "heavy", location: "readied" } },
        { type: "skill", name: "Magic", system: { level: 1 } },
        { type: "class", name: "Partial Test", system: { effortSkill: "Magic", effortAttributes: "int", effortBase: 0, artTradition: "", progression: [] } }
      ] }
    };
    CharacterData.prototype.prepareDerivedData.call(data);
    expect(data.ac).toBe(21); // 18, +2 from the focus, +1 Dex
    expect(data.encumbrance.readied.value).toBe(0);
    expect(data.attributes.con.mod).toBe(0); // 12 after the wound
    expect(data.strain).toMatchObject({ max: 14, permanent: 1 });
    expect(data.saves.luck).toBe(13);
    expect(data.effort.max).toBe(3); // Magic-1, +1 from the rule, +1 Int
  });
});
