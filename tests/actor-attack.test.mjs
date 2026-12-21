import { describe, expect, it } from "vitest";
globalThis.Actor = class {};
const { WwnActor } = await import("../module/documents/actor.mjs");

function actorWith({ ab = 1, mods = { str: 1, dex: 2 }, skills = [] }) {
  const actor = Object.create(WwnActor.prototype);
  actor.system = { attackBonus: ab, attributes: Object.fromEntries(Object.entries(mods).map(([k, mod]) => [k, { mod }])) };
  actor.items = skills.map(([name, level]) => ({ type: "skill", name, system: { level } }));
  return actor;
}

const weapon = (system) => ({ system: { damage: "1d8", attributes: new Set(["str", "dex"]), skill: "stab", ...system } });

describe("WwnActor.attackParts", () => {
  it("adds attack bonus, skill and the best attribute", () => {
    const parts = actorWith({ skills: [["Stab", 1]] }).attackParts(weapon());
    expect(parts).toMatchObject({ hit: 4, damage: "1d8 + 2", skillLevel: 1 });
  });

  it("applies -2 when the combat skill is missing", () => {
    expect(actorWith({}).attackParts(weapon()).hit).toBe(1);
  });

  it("adds Punch skill to Punch damage", () => {
    const w = weapon({ skill: "punch", damage: "1d2", attributes: new Set(["str"]) });
    expect(actorWith({ skills: [["Punch", 2]] }).attackParts(w).damage).toBe("1d2 + 1 + 2");
  });
});
