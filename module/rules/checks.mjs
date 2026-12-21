/**
 * Check, Effort and rest rules, with no Foundry dependency.
 */

/** Book skill check difficulties. */
export const DIFFICULTIES = [6, 8, 10, 12, 14];

/** Skill checks succeed on meeting or beating the difficulty. */
export function skillCheckSucceeds(total, difficulty) {
  return difficulty == null ? null : total >= difficulty;
}

/** Saves succeed on a d20 equal to or above the save target. */
export function saveSucceeds(roll, target) {
  return roll >= target;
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
 * they are Frail.
 */
export function nightsRest({ effort, strain, hp, level, frail = false }) {
  return {
    effort: { ...effort, scene: 0, day: 0 },
    spellsCast: 0,
    strain: Math.max(0, strain - 1),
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
