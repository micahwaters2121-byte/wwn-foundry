import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

// Foundry merges every English file the manifest lists.
const lang = Object.assign({}, ...JSON.parse(readFileSync("system.json", "utf8")).languages
  .filter(l => l.lang === "en").map(l => JSON.parse(readFileSync(l.path, "utf8"))));

function files(dir, ext) {
  return readdirSync(dir).flatMap(n => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p, ext) : p.endsWith(ext) ? [p] : [];
  });
}

describe("English text", () => {
  it("has every literal WWN key used in templates and code", () => {
    const used = new Set();
    for (const f of [...files("templates", ".hbs"), ...files("module", ".mjs")]) {
      for (const [, key] of readFileSync(f, "utf8").matchAll(/["'](WWN\.[A-Za-z0-9.]+[A-Za-z0-9])["']/g)) used.add(key);
    }
    const missing = [...used].filter(k => !(k in lang) && !Object.keys(lang).some(l => l.startsWith(`${k}.`)));
    expect(missing).toEqual([]);
  });

  it("never uses a key as both a label and a group (Foundry rejects the file)", () => {
    const keys = Object.keys(lang);
    const clashes = keys.filter(k => keys.some(other => other.startsWith(`${k}.`)));
    expect(clashes).toEqual([]);
  });
});

/** The ship sheet builds many of its keys from rules data. */
describe("Ship text", () => {
  it("names every option", async () => {
    await import("./fake-world.mjs");
    const r = await import("../module/rules/ships.mjs");
    const items = await import("../module/data/ship-items.mjs");
    const groups = {
      size: r.SIZES, range: r.RANGES, propulsion: r.PROPULSION, part: r.PART_KINDS, office: [...r.OFFICES, "general"],
      crew: Object.keys(r.CREW), supply: Object.keys(r.SUPPLIES), crisisKind: r.CRISES.filter(k => k !== "other"),
      effect: ["none", ...items.ACTION_EFFECTS], limit: ["none", "round", "battle"], harm: ["hull", "crew", "crewShort"], "item.fx": items.FITTING_EFFECTS,
      boost: ["ready", "confound", "crossT", "aimGuns", "aimSails", "defend", "pressWon", "pressLost", "glory"],
      gunnery: ["guns", "sails", "hull", "crew", "held"], "log.reason": ["half", "lostFight", "glory", "hungry"],
      tab: ["battle", "crew", "hull", "hold", "voyage", "notes"], log: ["sunk", "hulk", "careen", "refit", "cargoLost", "crisisStrikes"]
    };
    const missing = Object.entries(groups).flatMap(([g, ids]) => ids.map(id => `WWN.Ship.${g}.${id}`)).filter(k => !(k in lang));
    expect(missing).toEqual([]);
  });
});

/** The GM tools shorten their keys: L("turn.start") reads WWN.Faction.turn.start. */
describe("GM tools text", () => {
  const PREFIX = {
    "module/faction/ops.mjs": "WWN.Faction", "module/faction/turn-app.mjs": "WWN.Faction",
    "module/faction/sheet.mjs": "WWN.Faction", "module/gm/tools-app.mjs": "WWN.GM"
  };
  for (const [file, prefix] of Object.entries(PREFIX)) {
    it(`${file} only uses keys that exist`, () => {
      const source = readFileSync(file, "utf8");
      const keys = [...source.matchAll(/\bL\("([\w.]+)"/g)].map(m => `${prefix}.${m[1]}`);
      for (const [, a, b] of source.matchAll(/\bL\(\w+ \? "([\w.]+)" : "([\w.]+)"/g)) keys.push(`${prefix}.${a}`, `${prefix}.${b}`);
      expect(keys.length).toBeGreaterThan(0);
      expect(keys.filter(k => !(k in lang))).toEqual([]);
    });
  }

  it("names every faction option", async () => {
    const f = await import("../module/rules/factions.mjs");
    const groups = {
      stat: f.FACTION_STATS, short: f.FACTION_STATS, category: f.ASSET_CATEGORIES, magicRating: f.MAGIC_RATINGS,
      metric: f.GOAL_METRICS, trait: f.FACTION_TRAITS, setUp: Object.keys(f.FACTION_SIZES)
    };
    const missing = Object.entries(groups).flatMap(([g, ids]) => ids.map(id => `WWN.Faction.${g}.${id}`)).filter(k => !(k in lang));
    expect(missing).toEqual([]);
  });
});
