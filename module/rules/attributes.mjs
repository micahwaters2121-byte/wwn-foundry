/**
 * Pure rules helpers with no Foundry dependency, so they can be unit tested.
 */

/**
 * Attribute modifier for a 3–18 attribute score.
 * 3 → -2, 4–7 → -1, 8–13 → 0, 14–17 → +1, 18 → +2.
 * @param {number} score
 * @returns {number}
 */
export function attributeModifier(score) {
  if (!Number.isFinite(score)) throw new TypeError("score must be a number");
  if (score <= 3) return -2;
  if (score <= 7) return -1;
  if (score <= 13) return 0;
  if (score <= 17) return 1;
  return 2;
}
