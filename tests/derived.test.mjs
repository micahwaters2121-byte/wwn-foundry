import { describe, expect, it } from "vitest";
import {
  armorClass, attributeModifiers, baseAttackBonus, coinEncumbrance, encumbrance,
  hitBonus, itemEncumbrance, savingThrows, systemStrainMax
} from "../module/rules/derived.mjs";

const mods = attributeModifiers({ str: 18, dex: 14, con: 9, int: 7, wis: 12, cha: 3 });

describe("attributeModifiers", () => {
  it("maps every attribute", () => {
    expect(mods).toEqual({ str: 2, dex: 1, con: 0, int: -1, wis: 0, cha: -2 });
  });
});

describe("savingThrows", () => {
  it("is 15 minus best modifier at level 1", () => {
    expect(savingThrows(1, mods)).toEqual({ physical: 13, evasion: 14, mental: 15, luck: 15 });
  });
  it("drops by one per level and applies bonuses", () => {
    expect(savingThrows(3, mods, { mental: 2 })).toEqual({ physical: 11, evasion: 12, mental: 11, luck: 13 });
  });
});

describe("systemStrainMax", () => {
  it("equals Constitution", () => expect(systemStrainMax(13)).toBe(13));
});

describe("armorClass", () => {
  it("is 10 + Dex with nothing worn", () => expect(armorClass({ dexMod: 1 })).toBe(11));
  it("uses body armor", () => expect(armorClass({ armor: 16, dexMod: 1 })).toBe(17));
  it("uses a shield's AC when better than the armor", () => {
    expect(armorClass({ armor: 11, shield: 14, dexMod: 0 })).toBe(14);
  });
  it("gives +1 when armor already beats the shield", () => {
    expect(armorClass({ armor: 16, shield: 13, dexMod: 0 })).toBe(17);
  });
  it("adds a flat bonus", () => expect(armorClass({ armor: 12, dexMod: -1, bonus: 2 })).toBe(13));
});

describe("encumbrance", () => {
  it("allows half Strength readied and full Strength stowed at full speed", () => {
    expect(encumbrance(14, 7, 14)).toMatchObject({ readied: { max: 7 }, stowed: { max: 14 }, move: 30, overloaded: false });
  });
  it("slows to 20 ft for up to 2 extra readied", () => {
    expect(encumbrance(14, 9, 0).move).toBe(20);
  });
  it("slows to 15 ft for up to 8 extra stowed", () => {
    expect(encumbrance(10, 0, 18).move).toBe(15);
  });
  it("is overloaded past that", () => {
    expect(encumbrance(10, 0, 19)).toMatchObject({ move: 0, overloaded: true });
  });
});

describe("itemEncumbrance", () => {
  it("multiplies by quantity", () => expect(itemEncumbrance({ encumbrance: 2, quantity: 2 })).toBe(4));
  it("bundles three to an item", () => expect(itemEncumbrance({ quantity: 4, perItem: 3 })).toBe(2));
  it("ignores weightless items", () => expect(itemEncumbrance({ encumbrance: 0, quantity: 9 })).toBe(0));
});

describe("coinEncumbrance", () => {
  it("counts each full 100 coins", () => expect(coinEncumbrance(250)).toBe(2));
});

describe("hitBonus", () => {
  it("adds attack bonus, skill and the best attribute", () => {
    expect(hitBonus({ attackBonus: 1, skillLevel: 1, attributeMods: [2, 1] })).toBe(4);
  });
  it("applies -2 when untrained", () => {
    expect(hitBonus({ attackBonus: 0, skillLevel: -1, attributeMods: [0] })).toBe(-2);
  });
});

describe("baseAttackBonus", () => {
  const warrior = [{ level: 1, attackBonus: 1 }, { level: 2, attackBonus: 2 }, { level: 3, attackBonus: 3 }];
  const expert = [{ level: 1, attackBonus: 0 }, { level: 2, attackBonus: 1 }];
  it("reads the row for the level", () => expect(baseAttackBonus(2, [warrior])).toBe(2));
  it("uses the highest row at or below the level", () => expect(baseAttackBonus(5, [expert])).toBe(1));
  it("takes the best class without stacking", () => expect(baseAttackBonus(2, [expert, warrior])).toBe(2));
  it("is 0 with no class", () => expect(baseAttackBonus(4, [])).toBe(0));
});
