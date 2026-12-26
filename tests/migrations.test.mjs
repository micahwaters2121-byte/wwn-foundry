import { describe, expect, it } from "vitest";
import { refreshFields } from "../module/migrations.mjs";

describe("refreshing owned items from the compendium", () => {
  const source = { hitDieFloor: true, plainHitDie: false, casting: "", castingTable: [], effortFromBonus: true, rules: [{ key: "x" }], effortSkill: "" };
  it("fills in rules fields and leaves the owner's alone", () => {
    const own = { hitDieFloor: false, plainHitDie: false, casting: "", castingTable: [], effortFromBonus: false, rules: [], effortSkill: "Know" };
    const { update, written } = refreshFields("class", own, source);
    expect(update).toEqual({ hitDieFloor: true, effortFromBonus: true, rules: [{ key: "x" }] });
    expect(written.hitDieFloor).toBe(true);
  });
  it("keeps what was edited since the last refresh, this time and later", () => {
    const last = refreshFields("art", { minLevel: 1, damage: "" }, { minLevel: 3, damage: "1d6" }).written;
    const own = { minLevel: 3, damage: "3d6" };
    const again = refreshFields("art", own, { minLevel: 4, damage: "1d8" }, last);
    expect(again.update).toEqual({ minLevel: 4 });
    expect(refreshFields("art", { minLevel: 4, damage: "3d6" }, { minLevel: 4, damage: "1d10" }, again.written).update).toEqual({});
  });
  it("corrects limits of modifier changes without moving picks", () => {
    const row = { options: "any", value: 1, limit: null, minLevel: 1 };
    expect(refreshFields("focus", { modifiers: [row] }, { modifiers: [{ ...row, limit: 3 }] }).update).toEqual({ modifiers: [{ ...row, limit: 3 }] });
    const homebrew = [{ ...row, value: 2 }];
    expect(refreshFields("focus", { modifiers: homebrew }, { modifiers: [{ ...row, limit: 3 }] }).update).toEqual({});
  });
});
