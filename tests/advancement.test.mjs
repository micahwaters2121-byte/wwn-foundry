import { describe, expect, it } from "vitest";
import {
  attributeBoostCost, canLevelUp, focusSkillGrant, gainsFocus, payFor, skillPointsGained, skillRaiseCost, xpForLevel
} from "../module/rules/advancement.mjs";

describe("experience", () => {
  it("uses the fast and slow tables", () => {
    expect(xpForLevel(2)).toBe(3);
    expect(xpForLevel(10)).toBe(93);
    expect(xpForLevel(2, "slow")).toBe(6);
    expect(xpForLevel(10, "slow")).toBe(139);
    expect(xpForLevel(11)).toBeNull();
  });
  it("knows when a level is ready", () => {
    expect(canLevelUp(1, 2)).toBe(false);
    expect(canLevelUp(1, 3)).toBe(true);
    expect(canLevelUp(1, 3, "slow")).toBe(false);
    expect(canLevelUp(10, 500)).toBe(false);
  });
  it("grants foci at 2, 5, 7, 10 and expert points", () => {
    expect([1, 2, 3, 5, 7, 10].map(gainsFocus)).toEqual([false, true, false, true, true, true]);
    expect(skillPointsGained(true)).toEqual({ general: 3, expert: 1 });
    expect(skillPointsGained(false)).toEqual({ general: 3, expert: 0 });
  });
});

describe("skill points", () => {
  it("costs skills by the table", () => {
    expect(skillRaiseCost(-1)).toEqual({ cost: 1, minLevel: 1 });
    expect(skillRaiseCost(0)).toEqual({ cost: 2, minLevel: 1 });
    expect(skillRaiseCost(1)).toEqual({ cost: 3, minLevel: 3 });
    expect(skillRaiseCost(2)).toEqual({ cost: 4, minLevel: 6 });
    expect(skillRaiseCost(3)).toEqual({ cost: 5, minLevel: 9 });
    expect(skillRaiseCost(4)).toBeNull();
  });
  it("costs attribute boosts by count", () => {
    expect(attributeBoostCost(0)).toEqual({ cost: 1, minLevel: 2 });
    expect(attributeBoostCost(2)).toEqual({ cost: 3, minLevel: 3 });
    expect(attributeBoostCost(4)).toEqual({ cost: 5, minLevel: 9 });
    expect(attributeBoostCost(5)).toBeNull();
  });
  it("pays with expert points first, but not for combat skills", () => {
    expect(payFor({ cost: 2, minLevel: 1 }, { level: 2, general: 3, expert: 1 })).toEqual({ ok: true, general: 1, expert: 1 });
    expect(payFor({ cost: 2, minLevel: 1 }, { level: 2, general: 3, expert: 1, combat: true })).toEqual({ ok: true, general: 2, expert: 0 });
    expect(payFor({ cost: 3, minLevel: 3 }, { level: 2, general: 9, expert: 0 })).toMatchObject({ ok: false, reason: "level" });
    expect(payFor({ cost: 4, minLevel: 1 }, { level: 5, general: 2, expert: 1 })).toMatchObject({ ok: false, reason: "points" });
  });
  it("a Focus skill grant is worth three points", () => {
    expect(focusSkillGrant(-1)).toEqual({ level: 1, credit: 0 });
    expect(focusSkillGrant(0)).toEqual({ level: 1, credit: 1 });
    expect(focusSkillGrant(1)).toEqual({ level: 2, credit: 0 });
    expect(focusSkillGrant(4)).toEqual({ level: 4, credit: 3 });
  });
});
