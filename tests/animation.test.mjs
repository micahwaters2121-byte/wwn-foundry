import { describe, expect, it } from "vitest";
import { ANIMATIONS, isFilePath, spellCategory, weaponCategory } from "../module/animation/catalog.mjs";

describe("animation catalog", () => {
  it("matches weapons by name before falling back to the skill", () => {
    expect(weaponCategory({ name: "Greatsword", skill: "stab" })).toBe("greatsword");
    expect(weaponCategory({ name: "Light Crossbow", skill: "shoot" }, false)).toBe("crossbow");
    expect(weaponCategory({ name: "Longbow", skill: "shoot" }, false)).toBe("bow");
    expect(weaponCategory({ name: "Throwing Knife", skill: "shoot" }, false)).toBe("thrown");
    expect(weaponCategory({ name: "Battleaxe", skill: "stab" })).toBe("greataxe");
    expect(weaponCategory({ name: "Hand axe", skill: "stab" })).toBe("axe");
    expect(weaponCategory({ name: "Brass Knuckles", skill: "punch" })).toBe("unarmed");
    expect(weaponCategory({ name: "Mysterious thing", skill: "punch" })).toBe("unarmed");
    expect(weaponCategory({ name: "Mysterious thing", skill: "shoot" }, false)).toBe("ranged");
    expect(weaponCategory(null, true)).toBe("natural");
  });
  it("matches spells and arts by name", () => {
    expect(spellCategory("Flame Scourge", true)).toBe("fire");
    expect(spellCategory("Healing Touch", false, "art")).toBe("heal");
    expect(spellCategory("The Coruscating Coffin", true)).toBe("spellTarget");
    expect(spellCategory("The Coruscating Coffin", false)).toBe("spellSelf");
    expect(spellCategory("Unknown art", false, "art")).toBe("artSelf");
  });
  it("has a list for every category", () => {
    const categories = ["greatsword", "crossbow", "bow", "thrown", "greataxe", "axe", "unarmed", "ranged", "natural", "melee",
      "fire", "heal", "spellTarget", "spellSelf", "artSelf"];
    for (const c of categories) expect(ANIMATIONS[c]?.length).toBeGreaterThan(0);
  });
  it("tells file paths from database keys", () => {
    expect(isFilePath("modules/jb2a_patreon/Library/foo.webm")).toBe(true);
    expect(isFilePath("jb2a.arrow.physical.white")).toBe(false);
  });
});

import { SEARCH_WORDS, bestMatch, isSoundEntry } from "../module/animation/discovery.mjs";

describe("pack discovery", () => {
  const paths = [
    "psfx.melee.sword.swing.01", "psfx.ranged.arrow.release", "psfx.spells.fire.cast",
    "blfx.weapon.longsword.slash.01", "blfx.spell.fire.bolt", "othersfx.fire.whoosh"
  ];
  it("prefers earlier words, then earlier packs, then shorter paths", () => {
    expect(bestMatch(paths, SEARCH_WORDS.bow, ["psfx"])).toBe("psfx.ranged.arrow.release");
    expect(bestMatch(paths, SEARCH_WORDS.fire, ["psfx", "othersfx"])).toBe("psfx.spells.fire.cast");
    expect(bestMatch(paths, SEARCH_WORDS.fire, ["othersfx", "psfx"])).toBe("othersfx.fire.whoosh");
    expect(bestMatch(paths, SEARCH_WORDS.sword)).toBe("psfx.melee.sword.swing.01");
    expect(bestMatch(paths, ["slash"], ["blfx"])).toBe("blfx.weapon.longsword.slash.01");
  });
  it("needs whole words and known packs", () => {
    expect(bestMatch(["psfx.misc.swordfish"], ["sword"])).toBe(null);
    expect(bestMatch(paths, SEARCH_WORDS.heal)).toBe(null);
    expect(bestMatch(paths, SEARCH_WORDS.bow, ["nope"])).toBe(null);
  });
  it("tells sounds from videos", () => {
    expect(isSoundEntry('"modules/psfx/library/arrow.ogg"')).toBe(true);
    expect(isSoundEntry('"modules/jb2a/arrow.webm"')).toBe(false);
  });
});
