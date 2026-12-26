import { artList } from "./builder.mjs";

/**
 * Spellcasting limits by character level (index 0 = level 1). The full and
 * partial tables are shared by every spellcasting Mage tradition; the dual table
 * is for two partial spellcasting traditions together.
 */
export const CASTING_TABLES = {
  full: {
    maxLevel: [1, 1, 2, 2, 3, 3, 4, 4, 5, 5],
    cast: [1, 1, 2, 2, 3, 3, 4, 4, 5, 6],
    prepared: [3, 3, 4, 5, 6, 7, 8, 9, 10, 12]
  },
  partial: {
    maxLevel: [1, 1, 1, 1, 2, 2, 2, 2, 3, 3],
    cast: [1, 1, 1, 2, 2, 3, 3, 3, 4, 4],
    prepared: [2, 3, 3, 4, 5, 6, 7, 7, 8, 9]
  },
  dual: {
    maxLevel: [1, 1, 1, 2, 2, 2, 3, 3, 3, 4],
    cast: [1, 1, 2, 2, 2, 3, 3, 4, 4, 5],
    prepared: [3, 4, 5, 6, 8, 9, 10, 12, 13, 15]
  },
  // Heroic Mage (Deluxe p.357), used in place of the others.
  heroic: {
    maxLevel: [1, 1, 2, 2, 3, 3, 4, 4, 5, 5],
    cast: [2, 2, 4, 4, 6, 6, 8, 8, 10, 12],
    prepared: [4, 5, 6, 7, 8, 9, 10, 11, 12, 14]
  }
};

/**
 * Which table a character's classes use: a full spellcaster, one partial
 * spellcaster, or two partial spellcasters; Heroic Mages use their own table.
 * Null when nobody casts spells.
 * @param {Array<{partial:boolean, spellcaster:boolean}>} classes
 */
export function castingTable(classes, { heroicMage = false } = {}) {
  const casters = classes.filter(c => c.spellcaster);
  if (!casters.length) return null;
  if (heroicMage) return "heroic";
  if (casters.some(c => !c.partial)) return "full";
  return casters.length >= 2 ? "dual" : "partial";
}

/**
 * Spell limits at a level, plus how many casts are left today.
 * @param {string|null} table
 * @param {number} level
 * @param {number} used  spells cast since the last night's rest
 */
export function castingLimits(table, level, used = 0) {
  const t = CASTING_TABLES[table];
  if (!t) return null;
  const i = Math.min(10, Math.max(1, level)) - 1;
  const max = t.cast[i];
  return { table, maxLevel: t.maxLevel[i], max, used, left: Math.max(0, max - used), prepared: t.prepared[i] };
}

/**
 * A character's spell limits. Some classes cast from a pool of spell points: their
 * own table holds the points and prepared spells for each level, and the
 * Intelligence modifier is added to both. Everyone else counts casts per day.
 * @param {Array<object>} classes  class data
 * @param {{level:number, used?:number, intMod?:number, heroicMage?:boolean}} character  used: casts made, or points spent
 */
export function characterCasting(classes, { level, used = 0, intMod = 0, heroicMage = false }) {
  const table = castingTable(classes, { heroicMage });
  const limits = castingLimits(table, level, used);
  const points = !heroicMage && classes.find(c => c.spellcaster && c.casting === "points" && c.castingTable?.length);
  if (!limits || !points) return limits;
  const row = points.castingTable[Math.min(points.castingTable.length, Math.max(1, level)) - 1];
  const max = Math.max(0, row.points + intMod);
  return { ...limits, points: true, max, left: Math.max(0, max - used), prepared: Math.max(0, row.prepared + intMod) };
}

/** What casting a spell uses up: its level in spell points, or one of the day's casts. */
export function castCost(spell, limits) {
  return limits?.points ? Math.max(1, Number(spell.level) || 1) : 1;
}

/** The spell lists classes can learn from, lower-cased: their own, plus any a focus teaches. */
export function spellLists(classes, foci = []) {
  const own = classes.filter(c => c.spellcaster).flatMap(c => String(c.tradition ?? "").split(","));
  const taught = foci.filter(f => f.grantsTradition && f.tradition).flatMap(f => ["High Magic", f.tradition]);
  return new Set([...own, ...taught].map(t => t.trim().toLowerCase()).filter(Boolean));
}

/**
 * Which owed spell pick can be spent on a spell of a tradition. Picks tied to one
 * class (two partial Mages choose one each level) go first, the narrowest lists before others.
 * @param {string} tradition  the spell's
 * @param {{spellPicks:number, spellClasses?:Object<string, number>, classes:Array<object>, foci?:Array<object>}} owed
 * @returns {string|null} the class's art list, "" for a pick tied to no class, or null when none fits
 */
export function spellPickFor(tradition, { spellPicks, spellClasses = {}, classes, foci = [] }) {
  const t = String(tradition ?? "").trim().toLowerCase();
  const fits = lists => !lists.size || !t || lists.has(t);
  const tied = Object.entries(spellClasses).filter(([, n]) => n > 0)
    .map(([key, n]) => ({ key, n, cls: classes.find(c => artList(c) === key) })).filter(p => p.cls)
    .map(p => ({ ...p, lists: spellLists([p.cls]) })).sort((a, b) => a.lists.size - b.lists.size);
  const match = tied.find(p => fits(p.lists));
  if (match) return match.key;
  const free = spellPicks - tied.reduce((sum, p) => sum + p.n, 0);
  return free > 0 && fits(spellLists(classes, foci)) ? "" : null;
}

/**
 * Why a spell can't be cast now, as a lang key, or null when it can.
 * @param {{level:number, prepared:boolean}} spell
 * @param {{maxLevel:number, left:number, points?:boolean}|null} limits
 */
export function castBlocker(spell, limits) {
  if (!limits) return "WWN.Spell.notCaster";
  if (!spell.prepared) return "WWN.Spell.notPrepared";
  if (spell.level > limits.maxLevel) return "WWN.Spell.tooHigh";
  if (limits.left < castCost(spell, limits)) return limits.points ? "WWN.Spell.noPoints" : "WWN.Spell.noCasts";
  return null;
}
