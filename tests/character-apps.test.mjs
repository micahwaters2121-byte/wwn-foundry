import { beforeAll, describe, expect, it } from "vitest";

let shelves, parse, stabilizeDifficulty, crafting;
beforeAll(async () => {
  const api = { ApplicationV2: class {}, HandlebarsApplicationMixin: B => B, DialogV2: class {} };
  globalThis.foundry = { applications: { api }, data: { fields: {} } };
  ({ spellShelves: shelves } = await import("../module/character/spellbook-app.mjs"));
  ({ parseCharacterFile: parse } = await import("../module/character/transfer.mjs"));
  ({ stabilizeDifficulty } = await import("../module/character/conditions.mjs"));
  crafting = await import("../module/character/crafting-app.mjs");
});

const spell = (name, level, prepared = false) => ({ id: name, name, img: "", system: { level, prepared, tradition: "" } });

describe("spell book", () => {
  it("groups by level and sorts by name", () => {
    const list = shelves([spell("B", 2), spell("C", 1), spell("A", 1)], { maxLevel: 2, prepared: 3, preparedCount: 0 });
    expect(list.map(l => [l.level, l.spells.map(s => s.name)])).toEqual([[1, ["A", "C"]], [2, ["B"]]]);
  });
  it("locks spells that are too high, or when there is no room, but never a prepared one", () => {
    const [one, two] = shelves([spell("A", 1, true), spell("B", 1), spell("C", 2)], { maxLevel: 1, prepared: 1, preparedCount: 1 });
    expect(one.spells.map(s => s.locked)).toEqual([false, true]);
    expect(two.spells[0]).toMatchObject({ locked: true, tooHigh: true });
  });
});

describe("character files", () => {
  const file = over => JSON.stringify({ format: "wwn-character", version: 1, actor: { _id: "x", folder: "f", ownership: {}, type: "character", name: "A", system: { hirelings: [{ actorUuid: "Actor.old" }] } }, ...over });
  it("drops ids and links that belong to the old world", () => {
    const { data } = parse(file());
    expect(data).toEqual({ type: "character", name: "A", system: { hirelings: [{ actorUuid: "" }] } });
  });
  it("refuses other files", () => {
    expect(() => parse("{")).toThrow("WWN.Transfer.notJson");
    expect(() => parse(file({ format: "other" }))).toThrow("WWN.Transfer.wrongFile");
    expect(() => parse(file({ version: 2 }))).toThrow("WWN.Transfer.tooNew");
  });
});

describe("stabilizing", () => {
  it("gets harder each round and without tools", () => {
    expect(stabilizeDifficulty(0)).toBe(8);
    expect(stabilizeDifficulty(3, false)).toBe(13);
  });
});

describe("crafting guesses", () => {
  it("picks the creation row from a listed item", () => {
    expect(crafting.guessMagicType({ category: "elixir", creation: { cost: 1000 } })).toBe("single");
    expect(crafting.guessMagicType({ category: "device", creation: { cost: 12500 } })).toBe("charged");
    expect(crafting.guessMagicType({ category: "weapon", creation: { cost: 50000 } })).toBe("significant");
    expect(crafting.guessMagicType(undefined)).toBe("minor");
  });
  it("knows an hour's work from a week's", () => {
    const size = (name, cost) => crafting.guessSize({ type: "weapon", name, system: { cost } });
    expect([size("Spear, Heavy", 10), size("Dagger", 3), size("Mace", 15), size("Great Sword", 250)]).toEqual(["simple", "simple", "crafted", "major"]);
  });
});
