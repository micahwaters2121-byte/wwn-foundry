import { describe, expect, it } from "vitest";
import "./foundry-stub.mjs";
const { CharacterData } = await import("../module/data/actor-character.mjs");

function character(items = [], overrides = {}) {
  const data = {
    attributes: { str: { value: 14 }, dex: { value: 14 }, con: { value: 12 }, int: { value: 10 }, wis: { value: 9 }, cha: { value: 8 } },
    level: 2,
    strain: { value: 0 },
    effort: { max: 3, scene: 1, day: 1, indefinite: 0 },
    bonuses: { ac: 0, attack: 0, saves: { physical: 0, evasion: 0, mental: 0, luck: 0 } },
    currency: { cp: 0, sp: 150, gp: 0 },
    parent: { items },
    ...overrides
  };
  CharacterData.prototype.prepareDerivedData.call(data);
  return data;
}

const physical = (type, system) => ({ type, system: { isPhysical: true, quantity: 1, encumbrance: 1, perItem: 1, ...system } });

describe("CharacterData.prepareDerivedData", () => {
  it("derives modifiers, saves, strain and effort", () => {
    const c = character();
    expect(c.attributes.str.mod).toBe(1);
    expect(c.saves).toEqual({ physical: 13, evasion: 13, mental: 14, luck: 14 });
    expect(c.strain.max).toBe(12);
    expect(c.effort.available).toBe(1);
  });

  it("uses Readied armor and shield for AC and ignores Stowed armor", () => {
    const c = character([
      physical("armor", { ac: 16, category: "medium", location: "readied" }),
      physical("armor", { ac: 13, category: "shield", location: "readied" }),
      physical("armor", { ac: 19, category: "heavy", location: "stowed" })
    ]);
    expect(c.ac).toBe(18); // 16 armor, +1 shield, +1 Dex
  });

  it("takes attack bonus from the best class", () => {
    const c = character([
      { type: "class", system: { progression: [{ level: 1, attackBonus: 1 }, { level: 2, attackBonus: 2 }] } }
    ]);
    expect(c.attackBonus).toBe(2);
  });

  it("counts readied and stowed items plus coins", () => {
    const c = character([
      physical("weapon", { location: "readied", encumbrance: 2 }),
      physical("gear", { location: "stowed", quantity: 6, perItem: 3 }),
      { type: "skill", system: { isPhysical: false } }
    ]);
    expect(c.encumbrance.readied).toEqual({ value: 2, max: 7 });
    expect(c.encumbrance.stowed).toEqual({ value: 3, max: 14 });
    expect(c.encumbrance.move).toBe(30);
  });
});
