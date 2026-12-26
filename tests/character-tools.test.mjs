import { describe, expect, it } from "vitest";
import {
  acceptFlaw, advanceProjects, armorBonusLeft, isReady, maintenanceScore, maintenanceUsed, modificationFits, payFromPurse, planLearn, planMagic, planModification,
  planMundane, planResearch, progressPct, startOver, timeParts
} from "../module/rules/projects.mjs";
import { accrueWages, henchmenLimit, payWages, wagesOwed } from "../module/rules/hirelings.mjs";
import { instinctKind, moraleTriggers } from "../module/rules/morale.mjs";

describe("project plans", () => {
  it("mundane gear costs half its price", () => {
    expect(planMundane({ price: 10, size: "major" })).toMatchObject({ days: 7, materials: 5, difficulty: null });
  });
  it("masterwork costs ten times, takes twice as long and needs a check", () => {
    expect(planMundane({ price: 10, size: "major", masterwork: true })).toMatchObject({ days: 14, materials: 100, difficulty: 10 });
  });
  it("simple bundles take an hour per six", () => {
    expect(planMundane({ price: 1, size: "simple", quantity: 12, bundled: true }).days).toBeCloseTo(2 / 24);
  });
  it("an assistant makes rushing easier", () => {
    expect(planMundane({ rushed: true }).rushDifficulty).toBe(9);
    expect(planMundane({ rushed: true, assistant: true }).rushDifficulty).toBe(7);
  });
  it("extra doses raise a single-use item's difficulty only", () => {
    expect(planMagic({ type: "single", doses: 4 }).difficulty).toBe(10);
    expect(planMagic({ type: "minor", doses: 4 })).toMatchObject({ difficulty: 10, materials: 12500, components: true });
  });
  it("research: doubled materials halve the time, a lab is paid once", () => {
    expect(planResearch({ level: 3 })).toMatchObject({ days: 120, materials: 100000, lab: 250000, difficulty: 13 });
    expect(planResearch({ level: 3, hasLab: true, doubleMaterials: true, apprentice: true, specialist: true }))
      .toMatchObject({ days: 60, materials: 200000, lab: 0, bonus: 2 });
  });
  it("learning takes a week per level less Magic skill, at least a day", () => {
    expect(planLearn({ level: 3, magicSkill: 1 }).days).toBe(14);
    expect(planLearn({ level: 1, magicSkill: 2 }).days).toBe(1);
  });
  it("modification time halves for help and again for full-time work", () => {
    expect(planModification({ craft: 2, assistant: true, fullTime: true }).days).toBe(3.5);
  });
  it("an Artisan saves salvage, works any trade and never fails at masterwork", () => {
    const mod = { craft: 1, salvage: 2, cost: 5000 };
    expect(planModification({ ...mod, artisan: 1, first: true, saveSalvage: true })).toMatchObject({ salvage: 1, materials: 5000 });
    expect(planModification({ ...mod, salvage: 1, artisan: 1 }).salvage).toBe(1);
    expect(planModification({ ...mod, artisan: 2, first: true })).toMatchObject({ salvage: 1, materials: 2500 });
    expect(planModification({ ...mod, artisan: 2, saveSalvage: true })).toMatchObject({ salvage: 0, materials: 5000 });
    expect(planModification({ ...mod, salvage: 0, artisan: 2, saveSalvage: true }).salvage).toBe(0);
    expect(planMundane({ unusual: 9, artisan: 1 }).difficulty).toBe(null);
    expect([1, 2].map(artisan => planMundane({ masterwork: true, artisan }).difficulty)).toEqual([10, null]);
  });
  it("Armor Class from magic and modifications stops at +3", () => {
    expect([[0, 1], [2, 2], [3, 1], [3, -1]].map(([a, b]) => armorBonusLeft(a, b))).toEqual([1, 1, 0, -1]);
  });
  it("maintenance needs an Expert or an Artisan with Craft", () => {
    expect(maintenanceScore({ craft: 0, intMod: 1, expert: true })).toBe(1);
    expect(maintenanceScore({ craft: 1, intMod: 1, artisan: 1 })).toBe(7);
    expect(maintenanceScore({ craft: 4, artisan: 1 })).toBe(15);
    expect(maintenanceScore({ craft: -1, artisan: 1 })).toBe(0);
    expect(maintenanceUsed([{ name: "a" }, { name: "b", noMaintenance: true }])).toBe(1);
    expect(maintenanceScore({ craft: 2, expert: false })).toBe(0);
  });
});

describe("project progress", () => {
  const p = { kind: "research", state: "active", daysDone: 0, daysNeeded: 30, baseDays: 30, data: { level: 2 }, flaws: [] };
  it("only active projects advance, and finishing is reported once", () => {
    const { list, finished } = advanceProjects([p, { ...p, state: "paused" }], 31);
    expect(list.map(x => x.daysDone)).toEqual([30, 0]);
    expect(finished).toHaveLength(1);
    expect(advanceProjects(list, 1).finished).toHaveLength(0);
  });
  it("winding time back removes progress", () => {
    expect(advanceProjects([{ ...p, daysDone: 5 }], -2).list[0].daysDone).toBe(3);
  });
  it("24 separate hours make a day", () => {
    let list = [{ ...p, daysNeeded: 1 }];
    for (let i = 0; i < 24; i++) list = advanceProjects(list, 1 / 24).list;
    expect(isReady(list[0])).toBe(true);
    expect(progressPct(list[0])).toBe(100);
  });
  it("waits for parts from an adventure", () => {
    expect(isReady({ ...p, daysDone: 30, needsParts: true })).toBe(false);
    expect(isReady({ ...p, daysDone: 30, needsParts: true, hasParts: true })).toBe(true);
  });
  it("accepting flaws halves the time and stacks a bonus", () => {
    const once = acceptFlaw({ ...p, state: "failed" }, 1);
    expect(once).toMatchObject({ state: "active", daysNeeded: 15, retryBonus: 1 });
    expect(acceptFlaw(once, 2)).toMatchObject({ daysNeeded: 15, retryBonus: 2 });
    expect(acceptFlaw(once, 3).retryBonus).toBe(0);
    expect(acceptFlaw(once, 8).data.level).toBe(3);
    expect(acceptFlaw(once, 10).state).toBe("lost");
    expect(acceptFlaw({ ...once, kind: "magic" }, 10).state).toBe("active");
    expect(startOver(once)).toMatchObject({ daysNeeded: 30, retryBonus: 0, data: { level: 2 } });
    expect(startOver(acceptFlaw(acceptFlaw(once, 8), 8)).data.level).toBe(2);
  });
  it("describes time", () => {
    expect([1 / 24, 1, 3.5, 14, 60].map(timeParts)).toEqual([
      { unit: "hours", n: 1 }, { unit: "days", n: 1 }, { unit: "days", n: 3.5 }, { unit: "weeks", n: 2 }, { unit: "months", n: 2 }
    ]);
  });
});

describe("payFromPurse", () => {
  const worth = p => p.gp * 100 + p.sp * 10 + p.cp;
  it("never loses or invents coins", () => {
    for (let gp = 0; gp < 4; gp++) for (let sp = 0; sp < 12; sp += 3) for (let cp = 0; cp < 25; cp += 6) {
      for (const cost of [0, 0.1, 0.5, 1, 2.5, 7, 13.3, 30]) {
        const purse = { gp, sp, cp };
        const after = payFromPurse(purse, cost);
        if (worth(purse) < Math.round(cost * 10)) expect(after).toBeNull();
        else {
          expect(worth(after)).toBe(worth(purse) - Math.round(cost * 10));
          expect(Math.min(after.gp, after.sp, after.cp)).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });
});

describe("hirelings", () => {
  const guard = { active: true, wage: 2, period: "day", unpaidDays: 0 };
  it("wages build up and are paid off", () => {
    const [h] = accrueWages([guard], 3.5);
    expect(wagesOwed(h)).toBe(6);
    expect(payWages(h)).toMatchObject({ cost: 6, hireling: { unpaidDays: 0.5 } });
  });
  it("pays ahead when nothing is owed", () => {
    const { cost, hireling } = payWages(guard);
    expect(cost).toBe(2);
    expect(wagesOwed(accrueWages([hireling], 1)[0])).toBe(0);
  });
  it("lodging halves monthly pay only", () => {
    expect(payWages({ ...guard, wage: 50, period: "month", lodging: true }).cost).toBe(25);
    expect(payWages({ ...guard, lodging: true }).cost).toBe(2);
  });
  it("henchmen limit", () => expect([1, 3, 4, 10].map(henchmenLimit)).toEqual([1, 1, 2, 4]));
});

describe("morale triggers", () => {
  const up = { defeated: false, hp: 5, maxHp: 5 };
  const down = { defeated: true, hp: 0, maxHp: 5 };
  it("fires for the first loss, then for half the group", () => {
    expect(moraleTriggers([up, up, up, up])).toEqual([]);
    expect(moraleTriggers([down, up, up, up])).toEqual(["first"]);
    expect(moraleTriggers([down, down, up, up], { first: true })).toEqual(["losing"]);
    expect(moraleTriggers([down, down, up, up], { first: true, losing: true })).toEqual([]);
  });
  it("a lone creature checks at half hit points", () => {
    expect(moraleTriggers([{ ...up, hp: 2 }])).toEqual(["losing"]);
  });
  it("nobody left standing means no check", () => expect(moraleTriggers([down, down])).toEqual([]));
  it("picks an instinct table", () => {
    expect(instinctKind({ type: "Undead" })).toBe("undead");
    expect(instinctKind({ name: "Bandit" })).toBe("soldier");
    expect(instinctKind({ type: "beast", instinct: 7 })).toBe("violentBeast");
  });
});

describe("modifications fit their items", () => {
  const sword = { type: "weapon", system: { skill: "stab", range: { max: 0 } } };
  const spear = { type: "weapon", system: { skill: "stab", range: { max: 60 } } };
  const bow = { type: "weapon", system: { skill: "shoot", range: { max: 600 } } };
  const shirt = { type: "armor", system: { category: "light" } };
  const shield = { type: "armor", system: { category: "shield" } };
  const fits = (mod, ...items) => items.map(i => modificationFits(mod, i));
  it("by the listed kinds", () => {
    expect(fits({ applies: ["projectile"] }, bow, spear, sword, shirt)).toEqual([true, false, false, false]);
    expect(fits({ applies: ["ranged"] }, bow, spear, sword)).toEqual([true, true, false]);
    expect(fits({ applies: ["thrown"] }, bow, spear, sword)).toEqual([false, true, false]);
    expect(fits({ applies: ["melee"] }, bow, spear, sword)).toEqual([false, true, true]);
    expect(fits({ applies: ["armor"] }, shirt, shield)).toEqual([true, false]);
  });
  it("by its bonuses when nothing is listed, and anything otherwise", () => {
    expect(fits({ damageBonus: 2 }, sword, shirt)).toEqual([true, false]);
    expect(fits({ encumbrance: -1 }, sword, shirt)).toEqual([false, true]);
    expect(fits({}, sword, shirt)).toEqual([true, true]);
  });
});

import { loyaltyStep, LOYALTY_ORDER } from "../module/rules/hirelings.mjs";

describe("hireling loyalty", () => {
  it("steps along the ladder and stops at the ends", () => {
    expect(loyaltyStep("steady", 1)).toBe("loyal");
    expect(loyaltyStep("steady", -1)).toBe("wavering");
    expect(loyaltyStep("devoted", 1)).toBe("devoted");
    expect(loyaltyStep("wavering", -3)).toBe(LOYALTY_ORDER.at(-1));
  });
  it("falls a step for each pay period owed past the first, except henchmen", () => {
    const guard = { active: true, wage: 2, period: "day", unpaidDays: 0, loyalty: "steady" };
    const [one] = accrueWages([guard], 1);
    expect(one.loyalty).toBe("steady");
    const [three] = accrueWages([guard], 3);
    expect(three).toMatchObject({ loyalty: "disloyal", loyaltyDrop: 2 });
    const [hench] = accrueWages([{ ...guard, henchman: true }], 3);
    expect(hench.loyalty).toBe("steady");
  });
});

describe("hireling loyalty at the bottom", () => {
  it("reports nothing when a Disloyal hireling can't fall further", () => {
    const [h] = accrueWages([{ active: true, wage: 2, period: "day", unpaidDays: 0, loyalty: "disloyal" }], 3);
    expect(h.loyalty).toBe("disloyal");
    expect(h.loyaltyDrop).toBeUndefined();
  });
});
