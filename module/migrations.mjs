/**
 * One-off data fixes run by the active GM when the world loads.
 *
 * Class items copied onto characters before the Deluxe classes had
 * spellsPerLevel and artLevels miss those fields, so level-ups gave no spells
 * or arts. Fill them in from the compendium class each item came from, and
 * grant the picks the character missed on levels already gained.
 */
import { levelUpMagic } from "./rules/builder.mjs";
import { ensureUntrainedSkill } from "./character/untrained.mjs";
import { isLeadGM } from "./lead-window.mjs";

const SYSTEM = "wwn-auto";

/** Picks owed for levels 2..level, as levelUpMagic adds them up. */
export function missedMagic(classes, level) {
  let spells = 0;
  const arts = {};
  for (let l = 2; l <= level; l++) {
    const gained = levelUpMagic(classes, l);
    spells += gained.spells;
    for (const [list, n] of Object.entries(gained.arts)) arts[list] = (arts[list] ?? 0) + n;
  }
  return { spells, arts };
}

async function backfillClassMagic(actor) {
  if (actor.getFlag(SYSTEM, "classMagicBackfilled")) return;
  let changed = false;
  for (const item of actor.items.filter(i => i.type === "class")) {
    const s = item.system;
    if (s.spellsPerLevel || s.artLevels) continue;
    const sourceUuid = item._stats?.compendiumSource;
    const source = sourceUuid ? await fromUuid(sourceUuid).catch(() => null) : null;
    if (!source || (!source.system.spellsPerLevel && !source.system.artLevels)) continue;
    await item.update({ "system.spellsPerLevel": source.system.spellsPerLevel, "system.artLevels": source.system.artLevels });
    changed = true;
  }
  if (changed && actor.system.level > 1) {
    const classes = actor.items.filter(i => i.type === "class").map(c => ({
      name: c.name, spellcaster: c.system.spellcaster, artTradition: c.system.artTradition,
      spellsPerLevel: c.system.spellsPerLevel, artLevels: c.system.artLevels
    }));
    const owed = missedMagic(classes, actor.system.level);
    const adv = actor.system.advancement;
    const artPicks = { ...(adv.artPicks ?? {}) };
    for (const [list, n] of Object.entries(owed.arts)) artPicks[list] = (artPicks[list] ?? 0) + n;
    await actor.update({
      "system.advancement.spellPicks": (adv.spellPicks ?? 0) + owed.spells,
      "system.advancement.artPicks": artPicks
    });
    console.log(`wwn-auto | ${actor.name}: granted ${owed.spells} missed spell pick(s) and art picks`, owed.arts);
  }
  await actor.setFlag(SYSTEM, "classMagicBackfilled", true);
}

/** What a refresh copies from the compendium, per item type. Everything else is the owner's. */
const REFRESHED = {
  class: ["hitDieFloor", "plainHitDie", "casting", "castingTable", "effortFromBonus", "rules"],
  focus: ["requires", "excludes", "requiresClass", "maxMod", "repeatable", "grantsTradition", "rules", "modifiers"],
  art: ["effort", "minLevel", "requiresArt", "damage", "save", "onSave", "healing", "strain", "rules"]
};

/**
 * A focus's modifier changes with the compendium's limits and starting levels.
 * Rows that no longer match are left alone, since the owner's picks go by position.
 */
function refreshedModifiers(own, source) {
  if (!own.length) return source;
  if (own.length !== source.length) return own;
  return own.map((e, i) => (e.options === source[i].options && e.value === source[i].value
    ? { ...e, limit: source[i].limit, minLevel: source[i].minLevel } : e));
}

/**
 * The changes that bring an owned item's rules fields up to date.
 * @param {string} type
 * @param {object} own     the item's stored system data
 * @param {object} source  the compendium item's
 * @param {object|null} last  what the last refresh wrote, by field: a value that differs now was edited, and stays
 * @returns {{update:object, written:object}} fields to change, and what to remember for next time
 */
export function refreshFields(type, own, source, last = null) {
  const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  const update = {};
  const written = {};
  for (const key of REFRESHED[type] ?? []) {
    if (source[key] === undefined) continue;
    if (last && key in last && !same(own[key], last[key])) {
      // Keep remembering the old value, so the owner's edit is still seen as one next time.
      written[key] = last[key];
      continue;
    }
    const next = key === "modifiers" ? refreshedModifiers(own.modifiers ?? [], source.modifiers) : source[key];
    if (!same(own[key], next)) update[key] = next;
    written[key] = next;
  }
  return { update, written };
}

/** The system's version and that of every module with items, so an update to any of them refreshes again. */
function contentVersions() {
  const modules = new Set(game.packs.filter(p => p.documentName === "Item" && p.metadata.packageType === "module").map(p => p.metadata.packageName));
  return [`${SYSTEM}@${game.system.version}`, ...[...modules].sort().map(id => `${id}@${game.modules.get(id)?.version ?? ""}`)].join(" ");
}

/** Bring the rules fields of characters' classes, foci and arts up to date with the compendiums they came from. */
async function refreshOwnedItems() {
  const versions = contentVersions();
  if (game.settings.get(SYSTEM, "refreshedVersions") === versions) return;
  const byName = new Map();
  for (const pack of game.packs) {
    if (pack.documentName !== "Item") continue;
    for (const e of await pack.getIndex()) {
      const key = `${e.type}|${e.name}`;
      if (e.type in REFRESHED) byName.set(key, [...(byName.get(key) ?? []), e.uuid]);
    }
  }
  let failed = false;
  for (const actor of game.actors.filter(a => a.type === "character")) {
    try {
      const updates = [];
      for (const item of actor.items) {
        const uuids = byName.get(`${item.type}|${item.name}`);
        if (!uuids) continue;
        const source = await fromUuid(uuids.includes(item._stats?.compendiumSource) ? item._stats.compendiumSource : uuids[0]);
        if (!source) continue;
        const stored = item.getFlag(SYSTEM, "refreshed");
        const { update, written } = refreshFields(item.type, item.toObject().system, source.toObject().system, stored ? JSON.parse(stored) : null);
        const note = JSON.stringify(written);
        if (!Object.keys(update).length && note === stored) continue;
        updates.push({
          _id: item.id, ...Object.fromEntries(Object.entries(update).map(([k, v]) => [`system.${k}`, v])), [`flags.${SYSTEM}.refreshed`]: note
        });
      }
      if (updates.length) await actor.updateEmbeddedDocuments("Item", updates);
    } catch (err) {
      failed = true;
      console.warn(`wwn-auto | refreshing items failed for ${actor.name}`, err);
    }
  }
  if (!failed) await game.settings.set(SYSTEM, "refreshedVersions", versions);
}

/** Items made before unit prices were stored have none, and Item Piles would sell them for free. */
async function storeUnitPrices() {
  const stale = items => items.filter(i => i.system?.isPhysical && i._source.system.unitPrice !== i.system.unitPrice)
    .map(i => ({ _id: i.id, "system.unitPrice": i.system.unitPrice }));
  try {
    const world = stale(game.items);
    if (world.length) await Item.updateDocuments(world);
    for (const actor of game.actors) {
      const owned = stale(actor.items);
      if (owned.length) await actor.updateEmbeddedDocuments("Item", owned);
    }
  } catch (err) {
    console.warn("wwn-auto | storing unit prices failed", err);
  }
}

export function registerMigrations() {
  // The versions characters' items were last refreshed from.
  game.settings.register(SYSTEM, "refreshedVersions", { scope: "world", config: false, type: String, default: "" });
  Hooks.once("ready", async () => {
    if (!isLeadGM()) return;
    await storeUnitPrices();
    for (const actor of game.actors.filter(a => a.type === "character")) {
      try {
        await ensureUntrainedSkill(actor);
        await backfillClassMagic(actor);
      } catch (err) {
        console.warn(`wwn-auto | class backfill failed for ${actor.name}`, err);
      }
    }
    await refreshOwnedItems();
  });
}
