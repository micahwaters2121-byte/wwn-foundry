import { describe, expect, it } from "vitest";
import { castBlocker, castCost, castingLimits, castingTable, characterCasting, spellLists, spellPickFor } from "../module/rules/spellcasting.mjs";

describe("spellcasting", () => {
  it("picks the table from the classes", () => {
    expect(castingTable([{ partial: false, spellcaster: false }])).toBe(null);
    expect(castingTable([{ partial: false, spellcaster: true }])).toBe("full");
    expect(castingTable([{ partial: true, spellcaster: true }, { partial: true, spellcaster: false }])).toBe("partial");
    expect(castingTable([{ partial: true, spellcaster: true }, { partial: true, spellcaster: true }])).toBe("dual");
  });
  it("reads the limits by level", () => {
    expect(castingLimits("full", 1, 0)).toMatchObject({ maxLevel: 1, max: 1, left: 1, prepared: 3 });
    expect(castingLimits("full", 10, 2)).toMatchObject({ maxLevel: 5, max: 6, left: 4, prepared: 12 });
    expect(castingLimits("partial", 4, 0)).toMatchObject({ maxLevel: 1, max: 2, prepared: 4 });
    expect(castingLimits("dual", 5, 3)).toMatchObject({ maxLevel: 2, max: 2, left: 0, prepared: 8 });
    expect(castingLimits(null, 3)).toBe(null);
  });
  it("blocks casts that break the rules", () => {
    const limits = castingLimits("full", 3, 0);
    expect(castBlocker({ level: 1, prepared: true }, limits)).toBe(null);
    expect(castBlocker({ level: 1, prepared: false }, limits)).toBe("WWN.Spell.notPrepared");
    expect(castBlocker({ level: 3, prepared: true }, limits)).toBe("WWN.Spell.tooHigh");
    expect(castBlocker({ level: 1, prepared: true }, castingLimits("full", 3, 2))).toBe("WWN.Spell.noCasts");
    expect(castBlocker({ level: 1, prepared: true }, null)).toBe("WWN.Spell.notCaster");
  });
});

describe("spell points", () => {
  const caster = { spellcaster: true, partial: false, casting: "points", castingTable: [{ points: 1, prepared: 2 }, { points: 3, prepared: 3 }, { points: 4, prepared: 4 }] };
  it("add the Intelligence modifier, down to none", () => {
    expect(characterCasting([caster], { level: 3, used: 1, intMod: 2 })).toMatchObject({ points: true, maxLevel: 2, max: 6, left: 5, prepared: 6 });
    expect(characterCasting([caster], { level: 1, intMod: -2 })).toMatchObject({ max: 0, left: 0, prepared: 0 });
  });
  it("are spent by spell level", () => {
    const limits = characterCasting([caster], { level: 3, used: 3 });
    expect(castCost({ level: 2 }, limits)).toBe(2);
    expect(castBlocker({ level: 2, prepared: true }, limits)).toBe("WWN.Spell.noPoints");
    expect(castBlocker({ level: 1, prepared: true }, limits)).toBe(null);
  });
  it("leave other casters with casts per day", () => {
    const limits = characterCasting([{ spellcaster: true, partial: false }], { level: 3, used: 1, intMod: 2 });
    expect(limits).toEqual(castingLimits("full", 3, 1));
    expect(castCost({ level: 2 }, limits)).toBe(1);
  });
});

describe("learning spells", () => {
  const high = { name: "Partial High Mage", spellcaster: true, tradition: "High Magic" };
  const fire = { name: "Partial Elementalist", spellcaster: true, tradition: "High Magic, Elementalist" };
  it("adds the tradition a focus teaches", () => {
    expect([...spellLists([high], [{ grantsTradition: true, tradition: "Necromancer" }])]).toEqual(["high magic", "necromancer"]);
  });
  it("keeps to the class chosen for the level", () => {
    const owed = { classes: [high, fire], spellPicks: 2, spellClasses: { "high mage": 2 } };
    expect(spellPickFor("High Magic", owed)).toBe("high mage");
    expect(spellPickFor("Elementalist", owed)).toBe(null);
    expect(spellPickFor("Elementalist", { ...owed, spellPicks: 3 })).toBe("");
    expect(spellPickFor("Elementalist", { ...owed, spellClasses: { "high mage": 1, elementalist: 1 } })).toBe("elementalist");
    expect(spellPickFor("High Magic", { ...owed, spellPicks: 0, spellClasses: {} })).toBe(null);
  });
});
