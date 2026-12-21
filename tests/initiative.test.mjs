import { describe, expect, it } from "vitest";
import { PC_TIE_BREAK, sideInitiative, sideModifier, sideOf } from "../module/rules/initiative.mjs";

describe("initiative", () => {
  it("puts player-owned and friendly tokens in the party", () => {
    expect(sideOf({ disposition: -1, playerOwned: true })).toBe("party");
    expect(sideOf({ disposition: 1, playerOwned: false })).toBe("party");
  });
  it("splits neutral and hostile sides", () => {
    expect(sideOf({ disposition: 0, playerOwned: false })).toBe("neutral");
    expect(sideOf({ disposition: -1, playerOwned: false })).toBe("hostile");
    expect(sideOf({ disposition: -2, playerOwned: false })).toBe("hostile");
  });
  it("uses the best modifier on a side", () => {
    expect(sideModifier([0, 2, -1])).toBe(2);
    expect(sideModifier([])).toBe(0);
  });
  it("lets the party win ties", () => {
    expect(sideInitiative("party", 5, 1)).toBe(6 + PC_TIE_BREAK);
    expect(sideInitiative("party", 5, 1)).toBeGreaterThan(sideInitiative("hostile", 6, 0));
  });
});
