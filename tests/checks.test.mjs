import { describe, expect, it } from "vitest";
import {
  classEffortMax, commitEffort, effortAvailable, endScene, instinctTriggers, moraleHolds, nightsRest,
  reclaimEffort, saveSucceeds, skillCheckSucceeds
} from "../module/rules/checks.mjs";

describe("checks", () => {
  it("skill checks meet or beat the difficulty", () => {
    expect(skillCheckSucceeds(8, 8)).toBe(true);
    expect(skillCheckSucceeds(7, 8)).toBe(false);
    expect(skillCheckSucceeds(7, null)).toBe(null);
  });
  it("saves meet or beat the target", () => {
    expect(saveSucceeds(15, 15)).toBe(true);
    expect(saveSucceeds(14, 15)).toBe(false);
  });
  it("Morale breaks on rolling over", () => {
    expect(moraleHolds(8, 8)).toBe(true);
    expect(moraleHolds(9, 8)).toBe(false);
  });
  it("Instinct triggers at or under the score", () => {
    expect(instinctTriggers(5, 5)).toBe(true);
    expect(instinctTriggers(6, 5)).toBe(false);
  });
});

describe("Effort", () => {
  const effort = { max: 3, scene: 0, day: 1, indefinite: 0 };
  it("counts every Committed duration", () => {
    expect(effortAvailable({ max: 4, scene: 1, day: 1, indefinite: 1 })).toBe(1);
  });
  it("commits for a duration", () => {
    expect(commitEffort(effort, "scene")).toEqual({ ...effort, scene: 1 });
  });
  it("refuses when none is left", () => {
    expect(commitEffort({ max: 1, scene: 0, day: 1, indefinite: 0 }, "day")).toBeNull();
  });
  it("rejects unknown durations", () => {
    expect(() => commitEffort(effort, "week")).toThrow();
  });
  it("reclaims indefinite Effort", () => {
    expect(reclaimEffort({ ...effort, indefinite: 1 }).indefinite).toBe(0);
  });
  it("returns scene Effort when the scene ends", () => {
    expect(endScene({ ...effort, scene: 2 })).toEqual({ ...effort, scene: 0 });
  });
});

describe("nightsRest", () => {
  const base = { effort: { max: 3, scene: 1, day: 2, indefinite: 1 }, strain: 2, hp: { value: 3, max: 10 }, level: 2 };
  it("restores Effort, Strain and HP", () => {
    expect(nightsRest(base)).toEqual({ effort: { max: 3, scene: 0, day: 0, indefinite: 1 }, spellsCast: 0, strain: 1, hp: 5 });
  });
  it("caps HP at max and Strain at 0", () => {
    expect(nightsRest({ ...base, strain: 0, hp: { value: 9, max: 10 } })).toMatchObject({ strain: 0, hp: 10 });
  });
  it("Frail characters do not heal", () => {
    expect(nightsRest({ ...base, frail: true }).hp).toBe(3);
  });
});

describe("classEffortMax", () => {
  const mods = { int: 1, cha: 0, wis: 2 };
  it("full High Mage: 1 + Magic + best of Int/Cha", () => {
    expect(classEffortMax({ base: 1, skillLevel: 0, mods, attributes: ["int", "cha"] })).toBe(2);
  });
  it("partial casters are one lower, never below 1", () => {
    expect(classEffortMax({ base: 0, skillLevel: 0, mods: { int: -1, cha: -1 }, attributes: ["int", "cha"] })).toBe(1);
  });
  it("an untrained skill adds nothing", () => {
    expect(classEffortMax({ base: 0, skillLevel: -1, mods, attributes: ["wis"] })).toBe(2);
  });
});

describe("Effort pools", async () => {
  const { effortPoolKey, effortPools, poolForTradition } = await import("../module/rules/checks.mjs");
  it("keys pools by tradition", () => {
    expect(effortPoolKey("High Mage")).toBe("high-mage");
    expect(effortPoolKey("")).toBe("general");
  });
  it("merges two sources of one tradition, keeping the larger", () => {
    const pools = effortPools([{ key: "a", label: "A", max: 1 }, { key: "a", label: "A", max: 3 }, { key: "b", label: "B", max: 2 }], { b: { day: 2 } });
    expect(pools).toEqual([
      { key: "a", label: "A", max: 3, scene: 0, day: 0, indefinite: 0, available: 3 },
      { key: "b", label: "B", max: 2, scene: 0, day: 2, indefinite: 0, available: 0 }
    ]);
  });
  it("finds an art's pool, falling back to the first", () => {
    const pools = [{ key: "healer" }, { key: "necromancer" }];
    expect(poolForTradition(pools, "Necromancer").key).toBe("necromancer");
    expect(poolForTradition(pools, "Vowed").key).toBe("healer");
    expect(poolForTradition([], "Vowed")).toBeNull();
  });
});
