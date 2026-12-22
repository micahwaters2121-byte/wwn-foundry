import { describe, expect, it } from "vitest";
import "./foundry-stub.mjs";
const { CharacterData } = await import("../module/data/actor-character.mjs");

function character(items = [], overrides = {}) {
  const data = {
    attributes: { str: { value: 14 }, dex: { value: 14 }, con: { value: 12 }, int: { value: 10 }, wis: { value: 9 }, cha: { value: 8 } },
    level: 2,
    strain: { value: 0 },
    effort: { max: 3, scene: 1, day: 1, indefinite: 0, pools: {} },
    legate: { active: false, xp: 0, effort: 2, writPicks: 0 },
    spellsCast: 0,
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

  it("keeps one Effort pool per tradition (p.63)", () => {
    const magic = { type: "skill", name: "Magic", system: { level: 1 } };
    const heal = { type: "skill", name: "Heal", system: { level: 0 } };
    const mage = { type: "class", name: "Partial High Mage", system: { effortSkill: "Magic", effortBase: 0, effortAttributes: "int, cha", artTradition: "High Mage", progression: [] } };
    const healer = { type: "class", name: "Partial Healer", system: { effortSkill: "Heal", effortBase: 0, effortAttributes: "int, cha", artTradition: "Healer", progression: [] } };
    const c = character([magic, heal, mage, healer], {
      effort: { max: 0, scene: 0, day: 0, indefinite: 0, pools: { "high-mage": { scene: 1, day: 0, indefinite: 0 } } }
    });
    expect(c.effortPools.map(p => [p.key, p.max, p.available])).toEqual([["high-mage", 1, 0], ["healer", 1, 1]]);
    expect(c.effort.max).toBe(2);
    expect(c.effort.available).toBe(1);
  });

  it("adds Legate Effort as its own pool", () => {
    const c = character([], { legate: { active: true, xp: 0, effort: 3, writPicks: 0 } });
    expect(c.effortPools).toEqual([{ key: "legate", label: "Legate", max: 3, scene: 0, day: 0, indefinite: 0, available: 3 }]);
  });

  it("applies origin focus modifier changes with their limits", () => {
    const focus = { type: "focus", system: { modifiers: [
      { options: "dex", value: 1, limit: 2, optional: false },
      { options: "str, wis", value: -1, limit: -2, optional: false }
    ], modChoices: ["", "wis"] } };
    const c = character([focus]);
    expect(c.attributes.dex.mod).toBe(2);
    expect(c.attributes.dex.modChange).toBe(1);
    expect(c.attributes.wis.mod).toBe(-1);
    expect(c.attributes.str.mod).toBe(1);
    expect(c.saves.mental).toBe(14); // Wis now -1, so Cha (0) is the better one
  });

  it("uses the Heroic Mage table for heroic mages", () => {
    const caster = { type: "class", name: "High Mage", system: { spellcaster: true, partial: false, effortSkill: "", progression: [] } };
    const heroic = { type: "heroic", id: "h1", system: { kind: "mage", fray: "" } };
    const c = character([caster, heroic]);
    expect(c.heroic).toEqual({ kind: "mage", fray: "mage", id: "h1" });
    expect(c.casting.table).toBe("heroic");
    expect(c.casting.max).toBe(2);
  });
});
