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
