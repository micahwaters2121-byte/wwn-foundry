import { describe, expect, it } from "vitest";
import {
  airRounds, beats, chaseModifiers, fallDice, leapDifficulty, poisonDamage, slowestSide, speedOf, suffocationDamage
} from "../module/rules/hazards.mjs";

describe("opposed checks", () => {
  it("give ties to a player character, and otherwise to whoever resists", () => {
    expect(beats(8, 7)).toBe(true);
    expect(beats(7, 7, { pc: true })).toBe(true);
    expect(beats(7, 7, { otherPc: true })).toBe(false);
    expect(beats(7, 7, { pc: true, otherPc: true })).toBe(false);
  });
});

describe("falls", () => {
  it("do 1d6 per 10 full feet up to 20d6, and more for spikes", () => {
    expect([9, 10, 39, 500].map(f => fallDice(f))).toEqual([0, 1, 3, 20]);
    expect(fallDice(500, { spikes: "1" })).toBe(21);
  });
  it("halve the distance, not the dice, after a controlled leap", () => {
    expect(fallDice(30, { halved: true })).toBe(1);
    expect(fallDice(40, { halved: true })).toBe(2);
    expect([5, 20, 35].map(leapDifficulty)).toEqual([7, 9, 10]);
  });
});

describe("air and poison", () => {
  it("last by Constitution, four times as long when still", () => {
    expect(airRounds(13)).toBe(13);
    expect(airRounds(13, { still: true })).toBe(52);
    expect(airRounds(undefined)).toBe(10);
    expect([0.5, 1, 6].map(suffocationDamage)).toEqual([1, 1, 6]);
  });
  it("take half the maximum hit points, or all of them", () => {
    expect(poisonDamage(9)).toBe(4);
    expect(poisonDamage(1)).toBe(1);
    expect(poisonDamage(9, true)).toBe(9);
  });
});

describe("chases", () => {
  it("find the side with the slowest member", () => {
    expect(speedOf("20', fly 60'")).toBe(60);
    expect(speedOf("special")).toBeNull();
    expect(slowestSide([30, 20], [30])).toBe("party");
    expect(slowestSide([30], [20, 40])).toBe("pursuers");
    expect(slowestSide([30], [30])).toBe("");
    expect(slowestSide([30], [null])).toBe("");
  });
  it("help an outnumbered party with a plan and hold back the slower side", () => {
    expect(chaseModifiers({ party: 3, pursuers: 4, plan: "1", slowest: "party" })).toEqual({ party: 0, pursuers: 0 });
    expect(chaseModifiers({ party: 4, pursuers: 4, slowest: "pursuers" })).toEqual({ party: 0, pursuers: -2 });
  });
});
