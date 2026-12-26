import { describe, expect, it } from "vitest";
import {
  assetPurchase, attackerWins, attributeCost, automaticWinner, checkDice, checkFormula, damageAsset, excessAssets,
  expansionSites, factionIncome, factionMaxHp, factionRepair, factionUpkeep, goalProgress, payUpkeep, repairStep,
  rerollCounter, saleValue, salvageValue, turnOrder, unpaidAssets
} from "../module/rules/factions.mjs";

const stats = { cunning: 2, force: 3, wealth: 5 };

describe("faction numbers", () => {
  it("adds hit points from each attribute", () => {
    expect(factionMaxHp(stats)).toBe(2 + 4 + 9);
    expect(factionMaxHp({ cunning: 1, force: 1, wealth: 1 })).toBe(3);
  });
  it("prices the next attribute level and stops at 8", () => {
    expect(attributeCost(5)).toBe(12);
    expect(attributeCost(6)).toBe(16);
    expect(attributeCost(8)).toBe(null);
  });
  it("rounds income up as one total, and adds asset income", () => {
    // 5/2 + 5/4 = 3.75
    expect(factionIncome(stats)).toBe(4);
    expect(factionIncome(stats, [{ income: 1 }, {}])).toBe(5);
  });
});

describe("upkeep", () => {
  const force = n => Array.from({ length: n }, () => ({ category: "force" }));
  it("charges for assets over an attribute, but not bases", () => {
    const assets = [...force(5), { category: "base" }, { category: "base" }, { category: "wealth", upkeep: 2 }];
    expect(excessAssets(stats, assets)).toEqual([{ stat: "force", count: 2 }]);
    expect(factionUpkeep(stats, assets)).toEqual({ upkeep: 2, excess: 2, total: 4 });
  });
  it("loses the excess it can't pay for", () => {
    expect(payUpkeep(3, { upkeep: 2, excess: 2 })).toEqual({ treasure: 0, unpaidUpkeep: 0, lostExcess: 1 });
    expect(payUpkeep(1, { upkeep: 2, excess: 1 })).toEqual({ treasure: 0, unpaidUpkeep: 1, lostExcess: 1 });
    expect(payUpkeep(9, { upkeep: 2, excess: 2 })).toEqual({ treasure: 5, unpaidUpkeep: 0, lostExcess: 0 });
  });
});

describe("unpaid troops", () => {
  it("pays the dearest first and names the rest", () => {
    const assets = [{ id: "a", upkeep: 1 }, { id: "b", upkeep: 2 }, { id: "c" }];
    expect(unpaidAssets(2, assets).map(a => a.id)).toEqual(["a"]);
    expect(unpaidAssets(0, assets).map(a => a.id)).toEqual(["b", "a"]);
    expect(unpaidAssets(3, assets)).toEqual([]);
  });
});

describe("a rerolled attack", () => {
  it("risks at least 1d6 back", () => {
    expect(rerollCounter("")).toBe("1d6");
    expect(rerollCounter("1d4 - 1")).toBe("1d6");
    expect(rerollCounter("1d6")).toBe("1d6");
    expect(rerollCounter("1d4+1")).toBe("1d4+1");
    expect(rerollCounter("2d6")).toBe("2d6");
  });
});

describe("buying assets", () => {
  const asset = { category: "force", rating: 4, cost: 5, magic: "none" };
  const faction = { ...stats, magic: "low", treasure: 5 };
  it("needs the rating, the magic and the Treasure", () => {
    expect(assetPurchase(asset, faction).reason).toBe("rating");
    expect(assetPurchase({ ...asset, rating: 3, magic: "medium" }, faction).reason).toBe("magic");
    expect(assetPurchase({ ...asset, rating: 3, cost: 6 }, faction).reason).toBe("treasure");
    expect(assetPurchase({ ...asset, rating: 3 }, faction)).toMatchObject({ ok: true, cost: 5 });
  });
  it("takes a price other assets have changed", () => {
    expect(assetPurchase({ ...asset, rating: 3 }, faction, { adjust: -2 }).cost).toBe(3);
    expect(assetPurchase({ ...asset, rating: 3 }, faction, { adjust: 1 }).reason).toBe("treasure");
    expect(assetPurchase({ ...asset, rating: 3 }, faction, { adjust: -9 }).cost).toBe(0);
  });
  it("applies the cheap assets and overreach traits", () => {
    expect(assetPurchase({ ...asset, rating: 1, cost: 1 }, { ...faction, traits: ["cheapAssets"] }).cost).toBe(1);
    expect(assetPurchase({ ...asset, rating: 1 }, { ...faction, traits: ["cheapAssets"] }).cost).toBe(4);
    expect(assetPurchase({ ...asset, rating: 5 }, { ...faction, traits: ["overreach"] }).ok).toBe(true);
    expect(assetPurchase({ ...asset, rating: 6 }, { ...faction, traits: ["overreach"] }).ok).toBe(false);
    expect(assetPurchase(asset, { ...faction, traits: ["overreach"], overreached: 2 }).ok).toBe(false);
  });
});

describe("attribute checks", () => {
  it("builds the dice", () => {
    expect(checkFormula(4)).toBe("1d10 + 4");
    expect(checkFormula(4, { extra: 1 })).toBe("2d10kh + 4");
    expect(checkFormula(4, { hampered: true })).toBe("2d10kl + 4");
    expect(checkFormula(4, { extra: 1, hampered: true })).toBe("1d10 + 4");
  });
  it("reads traits from both sides", () => {
    const home = { traits: ["homeGround", "extraForce"], headquarters: "Port" };
    expect(checkDice("force", home, {}, { location: "port " })).toEqual({ extra: 2, hampered: false });
    expect(checkDice("force", {}, home, { location: "Port" })).toEqual({ extra: 0, hampered: true });
    expect(checkDice("force", {}, home, { location: "Hills" })).toEqual({ extra: 0, hampered: false });
    const ward = { traits: ["resistMagic"] };
    expect(checkDice("force", {}, ward, { attacking: true, magic: "medium" }).hampered).toBe(true);
    expect(checkDice("force", {}, ward, { attacking: true, magic: "low" }).hampered).toBe(false);
  });
  it("gives ties to the defender", () => {
    expect(attackerWins(9, 9)).toBe(false);
    expect(attackerWins(10, 9)).toBe(true);
  });
  it("lets a crushing power win only on more than double", () => {
    expect(automaticWinner({ rating: 7, traits: ["crushing"] }, { rating: 3 })).toBe("attacker");
    expect(automaticWinner({ rating: 6, traits: ["crushing"] }, { rating: 3 })).toBe(null);
    expect(automaticWinner({ rating: 8, traits: ["crushing"] }, { rating: 1, traits: ["crushing"] })).toBe(null);
    expect(automaticWinner({ rating: 1 }, { rating: 8, traits: ["crushing"] })).toBe("defender");
  });
});

describe("damage and repair", () => {
  it("passes base damage to the faction without the overflow", () => {
    expect(damageAsset({ category: "base", hp: 5 }, 7)).toEqual({ hp: 0, dealt: 5, destroyed: true, survived: false, factionDamage: 5 });
    expect(damageAsset({ category: "force", hp: 5 }, 2)).toMatchObject({ hp: 3, destroyed: false, factionDamage: 0 });
    expect(damageAsset({ category: "base", hp: 5 }, 9, { baseSurvives: true })).toMatchObject({ hp: 1, survived: true, destroyed: false });
  });
  it("costs more for each repeat repair", () => {
    expect(repairStep(stats, { category: "force" }, 0)).toEqual({ heals: 2, cost: 1 });
    expect(repairStep(stats, { category: "force" }, 2)).toEqual({ heals: 2, cost: 3 });
    expect(factionRepair({ force: 5, wealth: 2, cunning: 4 })).toBe(4);
  });
  it("pays half for undamaged assets only", () => {
    expect(saleValue({ cost: 5, hp: 4, maxHp: 4 })).toBe(2);
    expect(saleValue({ cost: 5, hp: 3, maxHp: 4 })).toBe(0);
    expect(salvageValue(5)).toBe(2);
  });
});

describe("the turn", () => {
  it("orders by initiative and keeps ties as given", () => {
    expect(turnOrder([{ id: "a", initiative: 3 }, { id: "b", initiative: 8 }, { id: "c", initiative: 3 }]).map(o => o.id)).toEqual(["b", "a", "c"]);
  });
  it("offers expansion only where there is an asset and no base", () => {
    expect(expansionSites([
      { category: "base", location: "Port" }, { category: "force", location: "port" },
      { category: "force", location: "Hills" }, { category: "wealth", location: "Hills" }, { category: "wealth", location: "" }
    ])).toEqual(["Hills"]);
  });
  it("counts only the goal's own metric, up to its target", () => {
    const goal = { name: "x", metric: "damage", progress: 8, target: 10 };
    expect(goalProgress(goal, "damage", 5)).toBe(10);
    expect(goalProgress(goal, "plantBase")).toBe(8);
  });
});
