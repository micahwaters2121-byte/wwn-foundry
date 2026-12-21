import { describe, expect, it } from "vitest";
import { applyHp, parseShock, resolveAttack, resolveWeaponShock, scaleDamage, shockDamage } from "../module/rules/attack.mjs";

describe("parseShock", () => {
  it.each([["2/13", { value: 2, ac: 13 }], ["2/AC 15", { value: 2, ac: 15 }], ["-", null], ["", null]])("%s", (text, out) => {
    expect(parseShock(text)).toEqual(out);
  });
});

describe("shockDamage", () => {
  const shock = { value: 2, ac: 15 };
  it("hits targets at or under the AC rating", () => expect(shockDamage({ shock, shockBonus: 1, targetAC: 15 })).toBe(3));
  it("skips heavier armor", () => expect(shockDamage({ shock, targetAC: 16 })).toBe(0));
  it("is 0 with no Shock", () => expect(shockDamage({ shock: null, targetAC: 10 })).toBe(0));
});

describe("resolveAttack", () => {
  const shock = { value: 2, ac: 15 };
  it("hits on meeting AC", () => {
    expect(resolveAttack({ hitTotal: 14, targetAC: 14, damageTotal: 5 })).toEqual({ hit: true, damage: 5, shock: false });
  });
  it("deals Shock on a melee miss", () => {
    expect(resolveAttack({ hitTotal: 10, targetAC: 13, damageTotal: 5, shock, shockBonus: 2 })).toEqual({ hit: false, damage: 4, shock: true });
  });
  it("deals nothing on a miss against heavy armor", () => {
    expect(resolveAttack({ hitTotal: 10, targetAC: 17, damageTotal: 5, shock })).toEqual({ hit: false, damage: 0, shock: false });
  });
  it("never deals less than Shock on a hit (book example: 4 Shock, rolled 3)", () => {
    expect(resolveAttack({ hitTotal: 20, targetAC: 13, damageTotal: 3, shock: { value: 4, ac: 15 } })).toEqual({ hit: true, damage: 4, shock: true });
  });
  it("ignores Shock for ranged attacks", () => {
    expect(resolveAttack({ hitTotal: 5, targetAC: 10, damageTotal: 5, shock, melee: false })).toEqual({ hit: false, damage: 0, shock: false });
  });
});

describe("scaleDamage and applyHp", () => {
  it("halves rounding down", () => expect(scaleDamage(5, 0.5)).toBe(2));
  it("doubles", () => expect(scaleDamage(5, 2)).toBe(10));
  it("clamps HP at 0", () => expect(applyHp({ value: 3, max: 10 }, 5)).toBe(0));
  it("heals up to max", () => expect(applyHp({ value: 8, max: 10 }, -5)).toBe(10));
});

describe("natural rolls and dash Shock", () => {
  it("a natural 20 always hits", () => {
    expect(resolveAttack({ hitTotal: 22, targetAC: 40, damageTotal: 5, natural: 20 }).hit).toBe(true);
  });
  it("a natural 1 always misses", () => {
    expect(resolveAttack({ hitTotal: 9, targetAC: 1, damageTotal: 5, natural: 1 }).hit).toBe(false);
  });
  it("reads 1/- as Shock against any AC", () => {
    const shock = parseShock("1/-");
    expect(shock).toEqual({ value: 1, ac: null });
    expect(shockDamage({ shock, targetAC: 20 })).toBe(1);
  });
});

describe("weapon Shock on NPC stat lines", () => {
  it.each([
    ["Wpn", { weapon: true, bonus: 0 }],
    ["Wpn+1", { weapon: true, bonus: 1 }],
    ["Wpn+4/-", { weapon: true, bonus: 4, ac: null }],
    ["Wpn+2/15", { weapon: true, bonus: 2, ac: 15 }]
  ])("parses %s", (text, out) => expect(parseShock(text)).toEqual(out));
  it("uses the weapon's Shock plus the bonus", () => {
    expect(resolveWeaponShock(parseShock("Wpn+1"), { value: 2, ac: 15 })).toEqual({ value: 3, ac: 15 });
    expect(resolveWeaponShock(parseShock("Wpn+4/-"), { value: 2, ac: 13 })).toEqual({ value: 6, ac: null });
  });
  it("has no Shock when the weapon has none", () => {
    expect(resolveWeaponShock(parseShock("Wpn"), null)).toBeNull();
  });
});
