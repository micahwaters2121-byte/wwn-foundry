import { describe, expect, it } from "vitest";
import { castBlocker, castingLimits, castingTable } from "../module/rules/spellcasting.mjs";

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
