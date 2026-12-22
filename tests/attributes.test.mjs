import { describe, expect, it } from "vitest";
import { attributeModifier } from "../module/rules/attributes.mjs";

describe("attributeModifier", () => {
  it.each([
    [3, -2], [4, -1], [7, -1], [8, 0], [13, 0], [14, 1], [17, 1], [18, 2]
  ])("score %i gives %i", (score, mod) => {
    expect(attributeModifier(score)).toBe(mod);
  });

  it("rejects non-numbers", () => {
    expect(() => attributeModifier("x")).toThrow(TypeError);
  });
});

describe("origin focus modifier changes", async () => {
  const { applyModifierChanges, resolveModifierEntries, modifierOptions } = await import("../module/rules/attributes.mjs");
  const base = { str: 0, dex: 2, con: -2, int: 0, wis: 1, cha: 0 };
  it("caps increases and floors decreases without undoing a modifier", () => {
    expect(applyModifierChanges(base, [{ attribute: "dex", value: 1, limit: 2 }]).dex).toBe(2);
    expect(applyModifierChanges(base, [{ attribute: "con", value: -1, limit: -2 }]).con).toBe(-2);
    expect(applyModifierChanges(base, [{ attribute: "wis", value: 1, limit: null }]).wis).toBe(2);
    expect(applyModifierChanges(base, [{ attribute: "str", value: 1, limit: 2 }]).str).toBe(1);
  });
  it("resolves picks: a single option applies itself, optional ones need a pick", () => {
    const entries = [
      { options: "con", value: 1, limit: 2 },
      { options: "dex, cha", value: -1, limit: -2 },
      { options: "dex", value: 1, optional: true }
    ];
    expect(resolveModifierEntries(entries, [])).toEqual([{ attribute: "con", value: 1, limit: 2 }]);
    expect(resolveModifierEntries(entries, ["", "cha", "dex"])).toEqual([
      { attribute: "con", value: 1, limit: 2 }, { attribute: "cha", value: -1, limit: -2 }, { attribute: "dex", value: 1, limit: null }
    ]);
    expect(modifierOptions("any")).toHaveLength(6);
  });
});
