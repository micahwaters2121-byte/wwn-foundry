import { describe, expect, it } from "vitest";
import {
  frayCanHit, frayFormula, frayKinds, legateCost, slayerHits, validHeroicClasses, validNoviceWrits, writInClass
} from "../module/rules/heroic.mjs";
import { castingLimits } from "../module/rules/spellcasting.mjs";
import { hitPointFormula, startingFocusPicks } from "../module/rules/builder.mjs";

const c = (uuid, archetype, partial, spellcaster = false) => ({ uuid, archetype, partial, spellcaster });

describe("heroic classes", () => {
  it("checks the class shapes each heroic class allows", () => {
    expect(validHeroicClasses("warrior", [c("w", "warrior", false)])).toBe(true);
    expect(validHeroicClasses("warrior", [c("e", "expert", false)])).toBe(false);
    expect(validHeroicClasses("mage", [c("hm", "mage", false, true), c("pn", "mage", true, true)])).toBe(true);
    expect(validHeroicClasses("mage", [c("a", "mage", true, true), c("b", "mage", true, true), c("h", "mage", true, false)])).toBe(false);
    expect(validHeroicClasses("adventurer", [c("a", "warrior", true), c("b", "expert", true), c("d", "mage", true, true)])).toBe(true);
    expect(validHeroicClasses("adventurer", [c("a", "warrior", true), c("b", "expert", true)])).toBe(false);
    expect(validHeroicClasses("adventurer", [c("w", "warrior", false), c("e", "expert", true)])).toBe(true);
  });

  it("rolls Fray by kind and limits Warrior and Expert Fray to lesser foes", () => {
    expect(frayFormula("warrior", 3)).toBe("1d8 + 3");
    expect(frayFormula("expert", 3)).toBe("1d8 + 1");
    expect(frayFormula("mage", 5)).toBe("1d4 + 2");
    expect(frayCanHit("warrior", 4, 3)).toBe(false);
    expect(frayCanHit("mage", 10, 1)).toBe(true);
    expect(frayKinds("adventurer", [c("a", "warrior", true), c("b", "mage", true, true)])).toEqual(["warrior", "mage"]);
  });

  it("Slayer hits creatures with hit dice up to the hero's level", () => {
    expect(slayerHits(3, 3)).toBe(true);
    expect(slayerHits(4, 3)).toBe(false);
  });

  it("uses the Heroic Mage spell table", () => {
    expect(castingLimits("heroic", 1)).toMatchObject({ maxLevel: 1, max: 2, prepared: 4 });
    expect(castingLimits("heroic", 10)).toMatchObject({ maxLevel: 5, max: 12, prepared: 14 });
  });

  it("adds Heroic Resilience and a changed Con modifier to hit points", () => {
    expect(hitPointFormula(1, [c("w", "warrior", false)], 10, { bonus: 12 })).toBe("1d6 + 14");
    expect(hitPointFormula(2, [c("e", "expert", false)], 10, { conMod: 1 })).toBe("2d6 + 2");
  });

  it("gives Heroic Adventurers a bonus focus pick", () => {
    expect(startingFocusPicks([c("w", "warrior", false)], { heroic: "adventurer" }).any).toBe(2);
  });
});

describe("Legates", () => {
  it("prices Legate XP purchases", () => {
    expect(legateCost("effort", { pool: 3 })).toBe(6);
    expect(legateCost("writ", { inClass: true })).toBe(3);
    expect(legateCost("writ", { inClass: false })).toBe(4);
    expect(legateCost("skills")).toBe(1);
    expect(legateCost("focus")).toBe(9);
  });

  it("matches Writ categories to classes", () => {
    expect(writInClass("martial", ["warrior"])).toBe(true);
    expect(writInClass("sorcerous", ["warrior"])).toBe(false);
    expect(writInClass("universal", [])).toBe(true);
  });

  it("needs one class Writ among a novice's two picks", () => {
    expect(validNoviceWrits(["martial", "sorcerous"], ["warrior"])).toBe(true);
    expect(validNoviceWrits(["universal", "sorcerous"], ["warrior"])).toBe(false);
  });
});
