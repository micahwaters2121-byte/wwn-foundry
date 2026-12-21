import { describe, expect, it } from "vitest";
import { splatterUpdates } from "../module/integrations/splatter.mjs";

describe("Splatter setup", () => {
  it("replaces stock 5e paths with ours", () => {
    expect(splatterUpdates({ currentHp: "attributes.hp.value", maxHp: "attributes.hp.max", creatureType: "", useWounds: false }))
      .toEqual({ currentHp: "hp.value", maxHp: "hp.max", creatureType: "creatureType" });
  });
  it("leaves paths the GM changed", () => {
    expect(splatterUpdates({ currentHp: "custom.hp", maxHp: "hp.max", creatureType: "creatureType", useWounds: true })).toEqual({});
  });
});
