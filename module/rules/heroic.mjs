/**
 * Heroic classes (book p.356-357) and Legates (p.358-369), with no Foundry
 * dependency. Both are optional rules switched on by world settings.
 */

/** Heroic Resilience: twelve bonus hit points on top of the usual maximum. */
export const HEROIC_HP_BONUS = 12;

/** Heroic Reflexes: heroes win initiative at the start of hostilities. Added to their roll. */
export const HEROIC_INITIATIVE = 100;

export const HEROIC_KINDS = ["warrior", "expert", "mage", "adventurer"];

/**
 * Whether a set of classes fits a heroic class.
 * - Heroic Warrior / Expert: one full Warrior / Expert.
 * - Heroic Mage: one full and one partial, or three partials, all spellcasting Mages.
 * - Heroic Adventurer: one full and one partial, or three partials.
 * Each class is {uuid, partial, archetype, spellcaster}.
 */
export function validHeroicClasses(kind, classes) {
  const full = classes.filter(c => !c.partial);
  const partial = classes.filter(c => c.partial);
  const distinct = new Set(classes.map(c => c.uuid)).size === classes.length;
  if (!distinct) return false;
  switch (kind) {
    case "warrior":
    case "expert":
      return classes.length === 1 && full.length === 1 && full[0].archetype === kind;
    case "mage":
      if (!classes.every(c => c.archetype === "mage" && c.spellcaster)) return false;
      return shapeOk(full, partial);
    case "adventurer":
      return shapeOk(full, partial);
    default:
      return false;
  }
}

function shapeOk(full, partial) {
  return (full.length === 1 && partial.length === 1) || (full.length === 0 && partial.length === 3);
}

/** How many classes of each kind a heroic class may still add, for the builder's class list. */
export function heroicClassLimit(kind) {
  if (kind === "warrior" || kind === "expert") return { full: 1, partial: 0, total: 1 };
  return { full: 1, partial: 3, total: 3 };
}

/** Fray kinds a hero may use: their class's own, or for Adventurers one of the archetypes they have. */
export function frayKinds(kind, classes) {
  if (kind === "warrior" || kind === "expert" || kind === "mage") return [kind];
  if (kind !== "adventurer") return [];
  const archetypes = new Set(classes.map(c => c.archetype));
  return ["warrior", "expert", "mage"].filter(a => archetypes.has(a));
}

/** Fray damage formula at a level: Warrior 1d8+level, Expert 1d8+half level, Mage 1d4+half level. */
export function frayFormula(kind, level) {
  const half = Math.floor(level / 2);
  if (kind === "warrior") return `1d8 + ${level}`;
  if (kind === "expert") return `1d8 + ${half}`;
  if (kind === "mage") return `1d4 + ${half}`;
  return null;
}

/** Warrior and Expert Fray only hit lesser foes (hit dice at or under the hero's level); Mage Fray hits anyone. */
export function frayCanHit(kind, targetHd, level) {
  if (kind === "mage") return true;
  return targetHd == null || targetHd <= level;
}

/** Slayer: the Heroic Warrior always hits lesser foes. */
export function slayerHits(targetHd, level) {
  return targetHd != null && targetHd <= level;
}

/** Heroic Determination heals 1d8 plus character level, for one System Strain. */
export function determinationFormula(level) {
  return `1d8 + ${level}`;
}

/* ---------------- Legates ---------------- */

export const WRIT_CATEGORIES = ["martial", "skillful", "sorcerous", "universal"];
const WRIT_ARCHETYPE = { martial: "warrior", skillful: "expert", sorcerous: "mage" };

/** Starting Legate Effort, and the Writs every Legate gains. */
export const LEGATE_START_EFFORT = 2;
export const LEGATE_FREE_WRITS = ["Legate's Impunity", "Legate's Wrath"];
export const LEGATE_START_PICKS = 2;

/** A Writ is in-class when its category matches one of the hero's archetypes; Universal Writs always are. */
export function writInClass(category, archetypes) {
  const c = String(category ?? "").toLowerCase();
  if (c === "universal") return true;
  return archetypes.includes(WRIT_ARCHETYPE[c]);
}

/**
 * Legate XP costs (p.359).
 * @param {"effort"|"writ"|"skills"|"focus"} purchase
 * @param {{pool?:number, inClass?:boolean}} opts
 */
export function legateCost(purchase, { pool = LEGATE_START_EFFORT, inClass = true } = {}) {
  switch (purchase) {
    case "effort": return pool * 2;
    case "writ": return inClass ? 3 : 4;
    case "skills": return 1;
    case "focus": return 9;
    default: return null;
  }
}

/**
 * A novice Legate's two picked Writs: at least one must suit their class.
 * @param {string[]} categories categories of the picked Writs
 * @param {string[]} archetypes the hero's class archetypes
 */
export function validNoviceWrits(categories, archetypes) {
  if (categories.length !== LEGATE_START_PICKS) return false;
  return categories.some(c => c !== "universal" && writInClass(c, archetypes));
}
