/**
 * Finds effects and sounds in whatever packs are registered with Sequencer
 * (JB2A, PSFX, BLFX and others), by matching words in their database paths.
 * Pure functions here; the bridge supplies the list of paths.
 */

/** Words to look for in database paths, per category. */
export const SEARCH_WORDS = {
  sword: ["sword", "slash", "blade"],
  greatsword: ["greatsword", "sword", "slash"],
  dagger: ["dagger", "knife", "stab"],
  rapier: ["rapier", "sword", "stab"],
  scimitar: ["scimitar", "sword", "slash"],
  axe: ["axe", "slash"],
  greataxe: ["greataxe", "axe", "slash"],
  mace: ["mace", "blunt", "bludgeon"],
  hammer: ["hammer", "blunt", "bludgeon"],
  maul: ["maul", "hammer", "blunt"],
  club: ["club", "blunt", "bludgeon"],
  staff: ["staff", "blunt", "bludgeon"],
  spear: ["spear", "pierce", "stab"],
  flail: ["flail", "blunt"],
  unarmed: ["unarmed", "punch", "fist"],
  natural: ["claw", "bite", "creature"],
  melee: ["melee", "slash", "swing"],
  bow: ["arrow", "bow"],
  crossbow: ["crossbow", "bolt", "arrow"],
  thrown: ["throw", "javelin", "dagger"],
  sling: ["sling", "rock", "bullet"],
  ranged: ["arrow", "projectile"],
  fire: ["fire", "flame"],
  cold: ["frost", "ice", "cold"],
  lightning: ["lightning", "thunder", "electric"],
  death: ["necrotic", "death", "dark"],
  heal: ["heal", "cure"],
  ward: ["shield", "ward", "abjuration"],
  teleport: ["teleport", "misty"],
  darkness: ["darkness", "shadow"],
  spellTarget: ["missile", "projectile", "bolt"],
  spellSelf: ["cast", "spell"],
  artSelf: ["cast", "magic"]
};

const SOUND = /\.(ogg|mp3|wav|flac|m4a|opus)\b/i;

/** True when a database entry points at audio rather than video or images. */
export function isSoundEntry(fileText) {
  return SOUND.test(fileText ?? "");
}

/** Split a database path into lower-case words. */
function words(path) {
  return path.toLowerCase().split(/[._\-\s/]+/);
}

/**
 * Best path for a category: it must contain the first-choice word or one of the
 * others as a whole word; earlier words score higher, then earlier packs, then
 * shorter paths. Paths are expected as "pack.rest.of.path".
 * @param {string[]} paths
 * @param {string[]} wanted     words in order of preference
 * @param {string[]} [packs]    pack prefixes in order of preference; others are ignored when given
 */
export function bestMatch(paths, wanted, packs = []) {
  let best = null;
  let bestScore = -Infinity;
  for (const path of paths) {
    const pack = path.split(".")[0].toLowerCase();
    const packRank = packs.length ? packs.indexOf(pack) : 0;
    if (packRank < 0) continue;
    const parts = words(path);
    const hit = wanted.findIndex(w => parts.includes(w));
    if (hit < 0) continue;
    const score = (wanted.length - hit) * 1000 - packRank * 100 - parts.length;
    if (score > bestScore) {
      best = path;
      bestScore = score;
    }
  }
  return best;
}


/**
 * Paths for the picker: every word typed must appear somewhere in the path, and
 * a pack filter keeps one pack. Sorted with shorter paths first, capped.
 */
export function filterEntries(paths, query = "", pack = "", limit = 200) {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  const out = [];
  for (const path of paths) {
    const lower = path.toLowerCase();
    if (pack && lower.split(".")[0] !== pack) continue;
    if (terms.every(t => lower.includes(t))) out.push(path);
  }
  out.sort((a, b) => a.length - b.length || a.localeCompare(b));
  return { total: out.length, paths: out.slice(0, limit) };
}

/** The pack names (first path part) found in a list of paths, sorted. */
export function packNames(paths) {
  return [...new Set(paths.map(p => p.split(".")[0].toLowerCase()))].sort();
}
