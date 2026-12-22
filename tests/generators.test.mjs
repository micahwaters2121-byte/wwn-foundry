import { describe, expect, it } from "vitest";
import {
  mergePairs, npcAverageHp, npcHpFormula, npcSave, scaleHitDice, sectionsHtml, splitValue, tablesFor, variantsOf, weightedPick
} from "../module/rules/generators.mjs";
import { npcWeaponParts } from "../module/rules/npc.mjs";
import { weaponBonuses } from "../module/rules/attack.mjs";

const table = (kind, variant, label, order) => ({ name: label, flag: { kind, variant, label, order } });
const TABLES = [table("court", "Noble", "Theme", 2), table("court", "", "Trouble", 1), table("court", "Guild", "Trade", 1), table("ruin", "", "Kind", 1)];
const text = { escape: s => String(s).replace(/</g, "&lt;"), tagLabel: p => p.toUpperCase() };

describe("choosing tables", () => {
  it("lists variants, and mixes shared tables into each", () => {
    expect(variantsOf(TABLES, "court")).toEqual(["Guild", "Noble"]);
    expect(tablesFor(TABLES, "court", "Noble").map(t => t.name)).toEqual(["Trouble", "Theme"]);
  });
});

describe("write-ups", () => {
  it("prints single, list, tag and paired results", () => {
    const html = sectionsHtml([
      { label: "Kind", results: [{ text: "Old <keep>" }] },
      { label: "Figures", pair: "p", results: [{ text: "A" }, { text: "B" }] },
      { label: "Tag", results: [{ text: "Haunted", description: "Cold.", tag: { enemies: ["x", "y"], friends: [] } }] },
      { label: "Power", pair: "p", results: [{ text: "Gold" }] }
    ], text);
    expect(html).toContain("<strong>Kind</strong> Old &lt;keep>");
    expect(html).toContain("<th>Figures</th><th>Power</th>");
    expect(html).toContain("<td>B</td><td></td>");
    expect(html).toContain("<h3>Haunted</h3><p>Cold.</p><ul><li><strong>ENEMIES:</strong> x; y</li></ul>");
    expect(html).not.toContain("FRIENDS");
  });
  it("keeps unpaired sections apart", () => {
    expect(mergePairs([{ label: "a", results: [] }, { label: "b", results: [] }])).toHaveLength(2);
  });
});

describe("treasure", () => {
  it("splits value without losing any", () => {
    for (const total of [0, 1, 7, 1234]) {
      const { coin, values } = splitValue(total, 0.5, 3);
      expect(coin + values.reduce((a, b) => a + b, 0)).toBe(total);
      expect(coin).toBeGreaterThanOrEqual(0);
    }
    expect(splitValue(100, 0, 3)).toEqual({ coin: 100, values: [] });
  });
  it("picks by weight", () => {
    const items = [{ id: "a", flag: { weight: 1 } }, { id: "b", flag: { weight: 3 } }];
    expect(weightedPick(items, () => 0.1).id).toBe("a");
    expect(weightedPick(items, () => 0.9).id).toBe("b");
    expect(weightedPick([])).toBe(null);
  });
});

describe("creature stat lines", () => {
  it("sets saves from Hit Dice", () => {
    expect([1, 2, 3, 4, 10, 40].map(npcSave)).toEqual([15, 14, 14, 13, 10, 2]);
  });
  it("moves the attack bonus with Hit Dice", () => {
    expect(scaleHitDice({ hd: 4, attackBonus: 6, ac: 15 }, 6)).toEqual({ hd: 6, attackBonus: 8, ac: 15, save: 12 });
    expect(scaleHitDice({ hd: 4, attackBonus: 1 }, 1).attackBonus).toBe(0);
  });
  it("rolls d8s, or 1d4 for half a die", () => {
    expect(npcHpFormula(3)).toBe("3d8");
    expect(npcHpFormula(0.5)).toBe("1d4");
    expect(npcAverageHp(3)).toBe(13);
  });
});

describe("tables shared by some variants", () => {
  const tables = [
    { name: "Build", flag: { kind: "npc", variants: ["Gentry", "Nobility"] } },
    { name: "Romance", flag: { kind: "npc", variant: "Story" } }
  ];
  it("lists every variant named and rolls the table for those alone", () => {
    expect(variantsOf(tables, "npc")).toEqual(["Gentry", "Nobility", "Story"]);
    expect(tablesFor(tables, "npc", "Gentry").map(t => t.name)).toEqual(["Build"]);
    expect(tablesFor(tables, "npc", "Story").map(t => t.name)).toEqual(["Romance"]);
  });
});

describe("weapon bonuses", () => {
  it("adds enchantment to both, flags to one, and caps each at +3", () => {
    expect(weaponBonuses({ system: { magicBonus: 1 }, flags: { "wwn-auto": { hitBonus: 1 } } })).toEqual({ hit: 2, damage: 1 });
    expect(weaponBonuses({ system: { magicBonus: 3 }, flags: { "wwn-auto": { hitBonus: 1, damageBonus: 2 } } })).toEqual({ hit: 3, damage: 3 });
    expect(weaponBonuses({ system: {} })).toEqual({ hit: 0, damage: 0 });
  });
  it("reaches a creature's damage and Shock", () => {
    expect(npcWeaponParts({ damage: "Wpn", shock: "Wpn" }, { damage: "1d8", shock: { value: 2, ac: 13 } }, 1))
      .toEqual({ damageFormula: "(1d8) + 1", shock: { value: 3, ac: 13 } });
  });
});
