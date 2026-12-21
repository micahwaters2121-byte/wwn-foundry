import { describe, expect, it } from "vitest";
import { ACTION_TYPES, COMBAT_ACTIONS, swarmBonus } from "../module/combat/actions.mjs";
import { readFileSync } from "node:fs";

describe("combat actions", () => {
  it("caps the Swarm Attack bonus at +6/+3", () => {
    expect(swarmBonus(0)).toEqual({ hit: 0, damage: 0 });
    expect(swarmBonus(2)).toEqual({ hit: 4, damage: 2 });
    expect(swarmBonus(5)).toEqual({ hit: 6, damage: 3 });
  });
  it("gives every action a known type and text", () => {
    const lang = JSON.parse(readFileSync("lang/en.json", "utf8"));
    for (const a of COMBAT_ACTIONS) {
      expect(ACTION_TYPES).toContain(a.type);
      expect(lang[`WWN.Combat.${a.id}.name`]).toBeTruthy();
      expect(lang[`WWN.Combat.${a.id}.desc`]).toBeTruthy();
      if (a.run === "notice") expect(lang[`WWN.Combat.${a.id}.note`]).toBeTruthy();
    }
  });
});
