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
 * Why a spell can't be cast now, as a lang key, or null when it can.
 * @param {{level:number, prepared:boolean}} spell
 * @param {{maxLevel:number, left:number}|null} limits
 */
export function castBlocker(spell, limits) {
  if (!limits) return "WWN.Spell.notCaster";
  if (!spell.prepared) return "WWN.Spell.notPrepared";
  if (spell.level > limits.maxLevel) return "WWN.Spell.tooHigh";
  if (limits.left <= 0) return "WWN.Spell.noCasts";
  return null;
}
