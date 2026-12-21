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
