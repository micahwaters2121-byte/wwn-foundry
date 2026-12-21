/**
 * Character advancement rules: XP thresholds, skill point costs, attribute
 * boosts and focus levels. Pure functions, no Foundry APIs.
 */

/** XP needed to reach each level (index = level). */
export const XP_TABLES = {
  fast: [null, 0, 3, 6, 12, 18, 27, 39, 54, 72, 93],
  slow: [null, 0, 6, 15, 24, 36, 51, 69, 87, 105, 139]
};

export const MAX_LEVEL = 10;
export const SKILL_POINTS_PER_LEVEL = 3;
export const FOCUS_LEVELS = [2, 5, 7, 10];
export const MAX_SKILL = 4;
export const MAX_ATTRIBUTE_BOOSTS = 5;

/** XP needed for a level, or null past level 10. */
export function xpForLevel(level, track = "fast") {
  return XP_TABLES[track]?.[level] ?? null;
}

/** True when the character has the XP for their next level. */
export function canLevelUp(level, xp, track = "fast") {
  const need = xpForLevel(level + 1, track);
  return need !== null && xp >= need;
}

/** Skill points gained on reaching a level; Experts get one extra non-combat point. */
export function skillPointsGained(isExpert) {
  return { general: SKILL_POINTS_PER_LEVEL, expert: isExpert ? 1 : 0 };
}

/** Does this level grant a new Focus level? */
export function gainsFocus(level) {
  return FOCUS_LEVELS.includes(level);
}

/**
 * Cost to raise a skill one step. `current` is -1 for an untrained skill.
 * @returns {{cost: number, minLevel: number}|null} null when already level-4
 */
export function skillRaiseCost(current) {
  const next = current + 1;
  if (next > MAX_SKILL) return null;
  const table = { 0: [1, 1], 1: [2, 1], 2: [3, 3], 3: [4, 6], 4: [5, 9] };
  const [cost, minLevel] = table[next];
  return { cost, minLevel };
}

/**
 * Cost of the next attribute boost given how many were bought already.
 * @returns {{cost: number, minLevel: number}|null} null after five boosts
 */
export function attributeBoostCost(boughtSoFar) {
  if (boughtSoFar >= MAX_ATTRIBUTE_BOOSTS) return null;
  const minLevels = [2, 2, 3, 6, 9];
  return { cost: boughtSoFar + 1, minLevel: minLevels[boughtSoFar] };
}

/**
 * Whether a purchase is allowed and which pools pay for it. Expert points
 * may only pay for non-combat skills or attributes and are spent first.
 * @returns {{ok: boolean, general?: number, expert?: number, reason?: string}}
 */
export function payFor({ cost, minLevel }, { level, general, expert, combat = false }) {
  if (level < minLevel) return { ok: false, reason: "level" };
  const fromExpert = combat ? 0 : Math.min(expert, cost);
  const fromGeneral = cost - fromExpert;
  if (fromGeneral > general) return { ok: false, reason: "points" };
  return { ok: true, general: fromGeneral, expert: fromExpert };
}

/**
 * A Focus whose first level grants a skill, taken after creation, counts as
 * three skill points spent on that skill, ignoring level minimums. Returns
 * the new skill level and the points left as credit.
 */
export function focusSkillGrant(current, points = 3) {
  let level = current;
  let left = points;
  for (;;) {
    const step = skillRaiseCost(level);
    if (!step || step.cost > left) break;
    left -= step.cost;
    level += 1;
  }
  return { level, credit: left };
}
