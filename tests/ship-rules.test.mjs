import { describe, expect, it } from "vitest";
import * as r from "../module/rules/ships.mjs";

const hull = { size: "medium", propulsion: "sail", hp: 21, ac: 13, grace: 1, miles: 100, oarMiles: 40, cargo: 50, weapons: 10, price: 2000, crewMin: 10, rowers: 0 };
const fitting = (effects, more = {}) => ({ kind: "fitting", tons: 0, tonsPercent: 0, cost: 0, costPercent: 0, effects, ...more });

describe("fitting out a ship", () => {
  it("adds up fittings, space, crew and price", () => {
    const fit = r.fitOut(hull, [
      fitting({ hpPercent: 10, ac: 1 }, { tonsPercent: 10, costPercent: 5 }), fitting({ milesPercent: 10, cargoPercent: 20 }),
      { kind: "gun", tons: 3, crew: 4, cost: 300 }
    ]);
    expect(fit).toMatchObject({ hp: 24, ac: 14, cargo: 60, fittingSpace: 50, partTons: 8, weaponTons: 3, gunCrew: 4, value: 2400 });
    expect(fit.sailMiles).toBeCloseTo(110);
  });

  it("stops a rigging bonus at its limit without lowering a nimbler hull, and ignores broken fittings", () => {
    const rig = fitting({ grace: 1, graceLimit: 2 });
    expect(r.fitOut(hull, [rig]).grace).toBe(2);
    expect(r.fitOut(hull, [rig, rig]).grace).toBe(2);
    expect(r.fitOut({ ...hull, grace: 3 }, [rig]).grace).toBe(3);
    expect(r.fitOut(hull, [{ ...rig, disabled: true }]).grace).toBe(1);
  });

  it("allows one size up for each reinforced mount", () => {
    const large = { kind: "gun", size: "large" };
    expect(r.oversized("medium", 0, [large])).toBe(1);
    expect(r.oversized("medium", 1, [large, large])).toBe(1);
    expect(r.oversized("small", 2, [large])).toBe(1);
  });
});

describe("the crew", () => {
  it("counts strength, heads and pay", () => {
    const crew = { seamen: 5, marines: 4, veterans: 1, rowers: 10, captives: 2, passengers: 3 };
    expect(r.crewStrength(crew)).toBe(14);
    expect(r.crewPay(crew)).toBe(5 * 25 + 4 * 40 + 100 + 250);
    expect(r.headcount(crew, 2)).toEqual({ all: 27, able: 12, rowing: 12 });
    expect(r.personStrength({ type: "character", level: 3 })).toBe(6);
    expect(r.personStrength({ type: "character", level: 3, warrior: true })).toBe(9);
    expect(r.personStrength({ type: "npc", hd: 2 })).toBe(2);
  });

  it("limps with half the hands and drifts with fewer", () => {
    expect(r.manning(10, 10)).toEqual({ grace: 0, speed: 1, adrift: false });
    expect(r.manning(5, 10)).toEqual({ grace: -2, speed: 0.5, adrift: false });
    expect(r.manning(4, 10).adrift).toBe(true);
    expect(r.manning(0, 1).adrift).toBe(true);
  });

  it("buries a share of every kind of hand", () => {
    const { crew, dead } = r.buryDead({ seamen: 20, marines: 10, extra: 0 }, 10);
    expect(crew).toMatchObject({ seamen: 10, marines: 5 });
    expect(dead).toBe(15);
    expect(r.fatalPercent(6, 2, true)).toBe(10);
    expect(r.fatalPercent(1, 3, false)).toBe(0);
  });
});

describe("sailing", () => {
  it("works out a day's distance by sail, oars and neglect", () => {
    const day = { byOar: false, rowing: 0, speed: 1 };
    expect(r.dailyMiles(hull, 100, day)).toBe(100);
    expect(r.dailyMiles(hull, 100, { ...day, speed: 0.5 })).toBe(50);
    const galley = { ...hull, propulsion: "both", rowers: 20 };
    expect(r.dailyMiles(galley, 100, { ...day, byOar: true, rowing: 20 })).toBe(40);
    expect(r.dailyMiles(galley, 100, { ...day, byOar: true, rowing: 19 })).toBe(0);
    expect(r.isRowed(galley, 20)).toBe(true);
    expect(r.isRowed(hull, 20)).toBe(false);
  });

  it("falls behind on upkeep a month at a time", () => {
    expect(r.monthsOwed(90, 180)).toBe(0);
    expect(r.monthsOwed(91, 0)).toBe(1);
    expect(r.monthsOwed(125, 181)).toBe(3);
    expect(r.neglect(1)).toEqual({ grace: -1, speed: 1, failsSail: false });
    expect(r.neglect(3)).toEqual({ grace: -3, speed: 0.5, failsSail: true });
  });

  it("weighs supplies by the load", () => {
    expect(r.supplyTons({ food: 251, water: 50, stores: 30, repair: 0 }, "large")).toBe(2 + 1 + 4);
  });
});

describe("ship battles", () => {
  it("knows what reaches, and moves the range a step", () => {
    expect(r.inRange("far", "near")).toBe(true);
    expect(r.inRange("near", "far")).toBe(false);
    expect(r.inRange("sighted", "beyond")).toBe(false);
    expect(r.shiftRange("near", true)).toBe("abreast");
    expect(r.shiftRange("abreast", true)).toBe("abreast");
    expect(r.shiftRange("sighted", false)).toBe("beyond");
  });

  it("always hits on a 20 and misses on a 1", () => {
    expect(r.gunneryHits(20, 21, 30)).toBe(true);
    expect(r.gunneryHits(1, 30, 10)).toBe(false);
    expect(r.gunneryHits(9, 12, 12)).toBe(true);
  });

  it("splits boarding losses", () => {
    expect(r.boardingDice(21)).toBe(3);
    expect(r.boardingLosses({ total: 10, dice: 3 }, { total: 6, dice: 2 })).toEqual({ winner: "a", a: 2, b: 7 });
    expect(r.boardingLosses({ total: 6, dice: 3, defend: 4 }, { total: 6, dice: 2 })).toEqual({ winner: null, a: 0, b: 3 });
  });

  it("puts losses on the crew before the heroes", () => {
    expect(r.takeCasualties(5, 0, 20)).toEqual({ casualties: 5, crew: 5, heroHp: 0 });
    expect(r.takeCasualties(5, 18, 20)).toEqual({ casualties: 20, crew: 2, heroHp: 12 });
  });

  it("stacks crises", () => {
    expect(r.crisisEffects(["omen", "trapped", "panic", "rigging"])).toEqual({ check: -3, rollTwice: true, strength: 0.45 });
    expect(r.crisisEffects(["rigging"], true).rollTwice).toBe(false);
  });
});
