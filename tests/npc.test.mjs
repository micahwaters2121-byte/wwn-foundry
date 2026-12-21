import { describe, expect, it } from "vitest";
import { npcWeaponParts } from "../module/rules/npc.mjs";
import { weaponItemShock } from "../module/rules/attack.mjs";

describe("NPC weapon attacks", () => {
  it("uses the weapon as is when the stat line is a natural attack", () => {
    expect(npcWeaponParts({ damage: "1d6", shock: "2/15" }, { damage: "1d6", shock: { value: 0, ac: 0 } }))
      .toEqual({ damageFormula: "1d6", shock: null });
    expect(npcWeaponParts({ damage: "1d8", shock: "None" }, { damage: "1d6+4", shock: { value: 5, ac: 15 } }))
      .toEqual({ damageFormula: "1d6+4", shock: { value: 5, ac: 15 } });
  });
  it("adds a Wpn stat line's bonus to the weapon", () => {
    expect(npcWeaponParts({ damage: "Wpn+1", shock: "Wpn+1" }, { damage: "1d8", shock: { value: 2, ac: 13 } }))
      .toEqual({ damageFormula: "(1d8)+1", shock: { value: 3, ac: 13 } });
  });
  it("reads Shock AC 0 as any AC", () => {
    expect(weaponItemShock({ value: 8, ac: 0 })).toEqual({ value: 8, ac: null });
    expect(weaponItemShock({ value: 0, ac: 15 })).toBe(null);
  });
});

import { spellDamageFor } from "../module/combat/spell-card.mjs";
describe("spell damage after saves", () => {
  it("halves or negates on a save as the spell says", () => {
    expect(spellDamageFor(9, { saved: false, halfOnSave: true })).toBe(9);
    expect(spellDamageFor(9, { saved: true, halfOnSave: true })).toBe(4);
    expect(spellDamageFor(9, { saved: true, negateOnSave: true })).toBe(0);
    expect(spellDamageFor(9, { saved: true })).toBe(9);
    expect(spellDamageFor(null)).toBe(0);
  });
});
