import { describe, expect, it } from "vitest";
import { givenTableFor, groupNameTables } from "../module/builder/names.mjs";

describe("builder name tables", () => {
  const entries = [
    { uuid: "a", flag: { culture: "Thur", kind: "male" } },
    { uuid: "b", flag: { culture: "Thur", kind: "female" } },
    { uuid: "c", flag: { culture: "Ka-Adun", kind: "male" } },
    { uuid: "d", flag: { culture: "Ka-Adun", kind: "family" } },
    { uuid: "e", flag: { culture: "Only Family", kind: "family" } },
    { uuid: "f" }
  ];
  it("groups by culture and skips cultures with no given names", () => {
    expect(groupNameTables(entries)).toEqual([
      { culture: "Ka-Adun", male: "c", family: "d" },
      { culture: "Thur", male: "a", female: "b" }
    ]);
  });
  it("picks a given-name table", () => {
    const thur = { male: "a", female: "b" };
    expect(givenTableFor(thur, "female")).toBe("b");
    expect(givenTableFor(thur, "any", () => 0.9)).toBe("b");
    expect(givenTableFor({ male: "c" }, "female")).toBe("c");
  });
});

import { cartTotal, silverAfterShopping } from "../module/rules/builder.mjs";
describe("starting silver shop", () => {
  it("totals a cart and checks it is affordable", () => {
    const cart = [{ cost: 10, quantity: 2 }, { cost: 0.2, quantity: 3 }];
    expect(cartTotal(cart)).toBe(20.6);
    expect(silverAfterShopping(100, cart)).toEqual({ total: 20.6, left: 79.4, affordable: true });
    expect(silverAfterShopping(20, cart).affordable).toBe(false);
  });
});

import { allowedFoci, ancestries } from "../module/rules/origins.mjs";
describe("origin foci toggles", () => {
  const foci = [{ name: "Alert", system: {} }, { name: "Elf", system: { origin: "Elf" } }, { name: "Elves, Forest", system: { origin: "Elf" } }, { name: "Dwarf", system: { origin: "Dwarf" } }];
  it("hides origin foci until their ancestry is on", () => {
    expect(allowedFoci(foci).map(f => f.name)).toEqual(["Alert"]);
    expect(allowedFoci(foci, { Elf: true }).map(f => f.name)).toEqual(["Alert", "Elf", "Elves, Forest"]);
    expect(ancestries(foci)).toEqual(["Dwarf", "Elf"]);
  });
});
