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

import { rsaConfigUpdate } from "../module/integrations/splatter.mjs";
describe("Ripper System Abstraction setup", () => {
  it("adds missing health and type paths and keeps the rest", () => {
    const next = rsaConfigUpdate({ options: { x: 1 }, paths: { health: { current: { source: "path", path: "" } } } });
    expect(next.options).toEqual({ x: 1 });
    expect(next.paths.health.current.path).toBe("hp.value");
    expect(next.paths.health.maximum.path).toBe("hp.max");
    expect(next.paths.actor.type.path).toBe("creatureType");
  });
  it("changes nothing when the GM set them", () => {
    const set = { paths: { health: { current: { path: "a" }, maximum: { path: "b" } }, actor: { type: { path: "c" } } } };
    expect(rsaConfigUpdate(set)).toBeNull();
  });
});
