import { afterEach, beforeEach, describe, expect, it } from "vitest";
import "./foundry-stub.mjs";
import { bestGreeter, groupLabel, reactionBand } from "../module/rules/reaction.mjs";
import { ITEM_PILES_PROFILE, createLootPile, stowItem } from "../module/integrations/item-piles.mjs";
import { hudDefaultSpot } from "../module/integrations/token-action-hud.mjs";
import { wwnPortrait } from "../module/integrations/carousel.mjs";

describe("reaction rolls", () => {
  it("reads the 2d6 total in five bands", () => {
    const at = n => reactionBand(n);
    expect([1, 2, 3, 5, 6, 8, 9, 11, 12, 15].map(at)).toEqual([
      "hostile", "hostile", "unfriendly", "unfriendly", "expected", "expected", "friendly", "friendly", "helpful", "helpful"
    ]);
  });
  it("suggests the best greeter, but nobody who would make it worse", () => {
    expect(bestGreeter([{ id: "a", mod: 0 }, { id: "b", mod: 2 }]).id).toBe("b");
    expect(bestGreeter([{ id: "a", mod: -1 }])).toBeNull();
    expect(bestGreeter([])).toBeNull();
  });
  it("names a group", () => {
    expect(groupLabel(["Bandit", "Wolf", "Bandit"])).toBe("2 × Bandit, Wolf");
  });
});

describe("Item Piles", () => {
  afterEach(() => { delete globalThis.game; });

  it("prices in silver with the book's exchange rates", () => {
    const rates = Object.fromEntries(ITEM_PILES_PROFILE.CURRENCIES.map(c => [c.data.path, c.exchangeRate]));
    expect(rates).toEqual({ "system.currency.gp": 10, "system.currency.sp": 1, "system.currency.cp": 0.1 });
    expect(ITEM_PILES_PROFILE.CURRENCIES.filter(c => c.primary).map(c => c.data.path)).toEqual(["system.currency.sp"]);
  });
  it("stows looted gear and tolerates the empty item it is checked with", () => {
    expect(stowItem({ system: { location: "readied" } }).system.location).toBe("stowed");
    expect(stowItem({})).toEqual({});
  });
  it("never loots what is part of a character", () => {
    const { filters } = ITEM_PILES_PROFILE.ITEM_FILTERS.find(f => f.path === "type");
    expect(filters.split(",")).toEqual(expect.arrayContaining(["class", "focus", "heroic"]));
  });
  it("makes no pile when the module is off", async () => {
    globalThis.game = { modules: new Map() };
    expect(await createLootPile({ items: [] })).toBeNull();
  });
  it("labels a placed pile with its own name, not its only item's", async () => {
    const updates = [];
    const token = { actorLink: false, update: async data => updates.push(data) };
    const createItemPile = async () => ({ tokenUuid: "Scene.s.Token.t" });
    globalThis.game = { modules: new Map([["item-piles", { active: true }]]), itempiles: { API: { createItemPile } } };
    globalThis.foundry.utils = { deepClone: structuredClone };
    globalThis.fromUuid = async () => token;
    expect(await createLootPile({ name: "Goblin trove", items: [{ name: "Silver" }], position: { x: 0, y: 0 }, sceneId: "s" })).toBe(token);
    const flags = { "item-piles": { data: { showItemName: false } } };
    expect(updates).toEqual([{ name: "Goblin trove", flags, delta: { name: "Goblin trove", flags } }]);
    delete globalThis.fromUuid;
  });
});

describe("Token Action HUD", () => {
  const at = o => hudDefaultSpot({
    screen: { width: 1600, height: 900 }, hud: { width: 600, height: 40 }, columnRight: 300, hotbarTop: 820, opensDown: false, ...o
  });
  it("starts above the hotbar, beside the left column", () => {
    expect(at()).toEqual({ left: 316, top: 764 });
  });
  it("stays near the top when it is set to open downward", () => {
    expect(at({ opensDown: true })).toEqual({ left: 316, top: 80 });
  });
  it("stays on a small screen", () => {
    expect(at({ screen: { width: 700, height: 500 }, hotbarTop: 420 })).toEqual({ left: 84, top: 364 });
  });
});

describe("Carousel Combat Tracker", () => {
  class Base {
    constructor(combatant) { this.combatant = combatant; }
    get hasPermission() { return true; }
    async getData() { return { initiative: "5.00", isInitiativeNaN: false, initiativeData: this.getInitiativeDisplay() }; }
  }
  const Portrait = wwnPortrait(Base);
  const wolf = { initiative: 5, actor: { type: "npc", hasPlayerOwner: false } };
  let hide;
  let isGM;
  beforeEach(() => {
    hide = true;
    isGM = false;
    globalThis.game = { get user() { return { isGM }; }, settings: { get: () => hide } };
  });
  afterEach(() => { delete globalThis.game; });

  it("hides a creature's initiative and stats from players", async () => {
    const portrait = new Portrait(wolf);
    const turn = await portrait.getData();
    expect(turn).toMatchObject({ initiative: null, isInitiativeNaN: true, initiativeData: { value: "" } });
    expect(portrait.hasPermission).toBe(false);
    expect(portrait.getDescription()).toBeNull();
  });
  it("shows them to the GM, and to players when the setting is off", async () => {
    isGM = true;
    expect((await new Portrait(wolf).getData()).initiativeData.value).toBe("5");
    isGM = false;
    hide = false;
    expect((await new Portrait(wolf).getData()).initiativeData.value).toBe("5");
  });
  it("shows characters to everyone, without the tie-break hundredths", async () => {
    const pc = { initiative: 7.01, actor: { type: "character", hasPlayerOwner: true } };
    expect((await new Portrait(pc).getData()).initiativeData.value).toBe("7");
  });
});
