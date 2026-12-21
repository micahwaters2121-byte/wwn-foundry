import { describe, expect, it } from "vitest";
import { filterEntries, packNames } from "../module/animation/discovery.mjs";

const paths = ["jb2a.fire_bolt.orange", "jb2a.sword.melee.white", "blfx.spell.fire.bolt", "psfx.fire.whoosh"];

describe("animation picker filter", () => {
  it("needs every typed word and keeps one pack when asked", () => {
    expect(filterEntries(paths, "fire bolt").paths).toEqual(["blfx.spell.fire.bolt", "jb2a.fire_bolt.orange"].sort((a, b) => a.length - b.length || a.localeCompare(b)));
    expect(filterEntries(paths, "fire", "psfx").paths).toEqual(["psfx.fire.whoosh"]);
    expect(filterEntries(paths, "", "", 2)).toMatchObject({ total: 4, paths: expect.any(Array) });
    expect(filterEntries(paths, "", "", 2).paths).toHaveLength(2);
  });
  it("lists pack names", () => {
    expect(packNames(paths)).toEqual(["blfx", "jb2a", "psfx"]);
  });
});

import { spellCategory, weaponCategory } from "../module/animation/catalog.mjs";
import { MAGIC_WORDS, SOUND_EXCLUDE, bestMatch } from "../module/animation/discovery.mjs";
describe("animation matching fixes", () => {
  it("matches spell words only at word starts", () => {
    expect(spellCategory("Mob Justice", true)).toBe("spellTarget");
    expect(spellCategory("The Inward Eye", false)).toBe("spellSelf");
    expect(spellCategory("Frost Lance", true)).toBe("cold");
  });
  it("reads Deluxe 'Sword, Great' names", () => {
    expect(weaponCategory({ name: "Sword, Great" })).toBe("greatsword");
    expect(weaponCategory({ name: "Hammer, Great" })).toBe("maul");
  });
  it("skips kitchen, workshop and spell sounds for weapons", () => {
    const paths = ["psfx.ambient.tools.hammer", "psfx.food.bite", "psfx.magic.fire-bolt", "psfx.weapons.crossbow.bolt"];
    expect(bestMatch(paths, ["hammer", "blunt"], [], SOUND_EXCLUDE)).toBeNull();
    expect(bestMatch(paths, ["crossbow", "bolt"], [], [...SOUND_EXCLUDE, ...MAGIC_WORDS])).toBe("psfx.weapons.crossbow.bolt");
  });
});
