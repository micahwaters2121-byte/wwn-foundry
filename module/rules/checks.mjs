/**
 * Check, Effort and rest rules, with no Foundry dependency.
 */

/** Book skill check difficulties. */
export const DIFFICULTIES = [6, 8, 10, 12, 14];

/** Skill checks succeed on meeting or beating the difficulty. */
export function skillCheckSucceeds(total, difficulty) {
  return difficulty == null ? null : total >= difficulty;
}

/** Saves succeed on a d20 equal to or above the save target. A natural 1 always fails. */
export function saveSucceeds(roll, target, natural = roll) {
  return natural !== 1 && roll >= target;
}

/** A Morale check fails (the creature breaks) when 2d6 rolls over Morale. */
export function moraleHolds(roll, morale) {
  return roll <= morale;
}

/** An Instinct check triggers when 1d10 rolls at or under Instinct. */
export function instinctTriggers(roll, instinct) {
  return roll <= instinct;
}

/** Durations Effort can be Committed for. */
export const EFFORT_DURATIONS = ["scene", "day", "indefinite"];

/** Effort still available to Commit. */
export function effortAvailable({ max, scene = 0, day = 0, indefinite = 0 }) {
  return Math.max(0, max - scene - day - indefinite);
}

/**
 * Commit one point of Effort for a duration.
 * @returns {object|null} the new Effort state, or null if none is available
 */
export function commitEffort(effort, duration, points = 1) {
  if (!EFFORT_DURATIONS.includes(duration)) throw new Error(`Unknown Effort duration: ${duration}`);
  if (effortAvailable(effort) < points) return null;
  return { ...effort, [duration]: (effort[duration] ?? 0) + points };
}

/** Reclaim indefinitely Committed Effort (an Instant action). */
export function reclaimEffort(effort, points = 1) {
  return { ...effort, indefinite: Math.max(0, (effort.indefinite ?? 0) - points) };
}

/** Effort Committed for the scene returns when the scene ends. */
export function endScene(effort) {
  return { ...effort, scene: 0 };
}

/**
 * A good night's rest: scene and day Effort return, one point of System
 * Strain is lost, and the character recovers HP equal to their level unless
 * they are Frail. recovery is how much Strain a night removes, and permanent
 * how much of it never goes away.
 */
export function nightsRest({ effort, strain, hp, level, frail = false, recovery = 1, permanent = 0 }) {
  return {
    effort: { ...effort, scene: 0, day: 0 },
    spellsCast: 0,
    strain: Math.min(strain, Math.max(permanent, strain - recovery)),
    hp: frail ? hp.value : Math.min(hp.max, hp.value + level)
  };
}

/**
 * Maximum Effort a class grants: its base (1 for full Mages, 0 for partials and
 * most other traditions) plus its Effort skill level plus the best of its listed
 * attribute modifiers, never below 1.
 * @param {{base:number, skillLevel:number, mods:Record<string,number>, attributes:string[]}} opts
 */
export function classEffortMax({ base = 0, skillLevel = 0, mods = {}, attributes = [] }) {
  const best = attributes.length ? Math.max(...attributes.map(a => mods[a] ?? 0)) : 0;
  return Math.max(1, base + Math.max(0, skillLevel) + best);
}

/** Stable key for an Effort pool from its tradition name ("High Mage" → "high-mage"). */
export function effortPoolKey(name) {
  return String(name ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "general";
}

/**
 * Effort pools, one per tradition (book p.63: an Adventurer with two traditions
 * has two pools, and neither fuels the other's arts). Two sources for the same
 * tradition keep the larger maximum.
 * @param {Array<{key:string, label:string, max:number}>} sources
 * @param {Record<string, {scene?:number, day?:number, indefinite?:number}>} committed
 */
export function effortPools(sources, committed = {}) {
  const byKey = new Map();
  for (const s of sources) {
    const prev = byKey.get(s.key);
    if (!prev || s.max > prev.max) byKey.set(s.key, s);
  }
  return [...byKey.values()].map(s => {
    const c = committed?.[s.key] ?? {};
    const pool = { key: s.key, label: s.label, max: s.max, scene: c.scene ?? 0, day: c.day ?? 0, indefinite: c.indefinite ?? 0 };
    pool.available = effortAvailable(pool);
    return pool;
  });
}

/** The pool an art draws on: the one for its tradition, else the first pool. */
export function poolForTradition(pools, tradition) {
  if (!pools.length) return null;
  const key = effortPoolKey(tradition);
  return pools.find(p => p.key === key) ?? pools[0];
}
