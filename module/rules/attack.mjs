/**
 * Attack resolution rules, with no Foundry dependency.
 *
 * - A hit roll hits when its total is equal to or greater than the target's AC.
 *   A natural 20 always hits and a natural 1 always misses.
 * - A missed melee attack still deals Shock when the weapon has Shock and the
 *   target's AC is equal to or lower than the Shock's AC rating. Shock damage
 *   is the weapon's Shock plus the attribute modifier and any Shock bonuses.
 * - A hit never deals less damage than the attack would have dealt in Shock.
 */

/**
 * Parse an NPC Shock entry such as "2/13", "2/AC 13", "1/-" or "-".
 * A dash after the slash means the Shock applies against any AC (ac: null).
 * @returns {{value:number, ac:number|null}|null}
 */
export function parseShock(text) {
  const str = String(text ?? "");
  const match = str.match(/(\d+)\s*\/\s*(?:AC\s*)?(\d+)/i);
  if (match) return { value: Number(match[1]), ac: Number(match[2]) };
  const any = str.match(/(\d+)\s*\/\s*[-–—]/);
  return any ? { value: Number(any[1]), ac: null } : null;
}

/** Shock damage an attack deals to a target, or 0 if the target is immune. */
export function shockDamage({ shock, shockBonus = 0, targetAC }) {
  if (!shock || shock.value <= 0) return 0;
  if (shock.ac !== null && shock.ac !== undefined && targetAC > shock.ac) return 0;
  return Math.max(0, shock.value + shockBonus);
}

/**
 * Resolve one attack against one target.
 * @param {object} opts
 * @param {number} opts.hitTotal      total of the hit roll
 * @param {number} opts.targetAC
 * @param {number} opts.damageTotal   total of the damage roll
 * @param {{value:number, ac:number}|null} [opts.shock]
 * @param {number} [opts.shockBonus]  attribute modifier and other Shock bonuses
 * @param {boolean} [opts.melee]      Shock only applies to melee attacks
 * @param {number|null} [opts.natural] the d20 result
 * @returns {{hit:boolean, damage:number, shock:boolean}}
 */
export function resolveAttack({ hitTotal, targetAC, damageTotal, shock = null, shockBonus = 0, melee = true, natural = null }) {
  const hit = natural === 20 ? true : natural === 1 ? false : hitTotal >= targetAC;
  const shockDmg = melee ? shockDamage({ shock, shockBonus, targetAC }) : 0;
  if (hit) {
    const rolled = Math.max(0, damageTotal);
    return { hit, damage: Math.max(rolled, shockDmg), shock: shockDmg > rolled };
  }
  return { hit, damage: shockDmg, shock: shockDmg > 0 };
}

/** Damage after a multiplier from the chat card (half rounds down). */
export function scaleDamage(amount, multiplier) {
  return Math.max(0, Math.floor(amount * multiplier));
}

/** New HP after damage (positive) or healing (negative), clamped to 0..max. */
export function applyHp({ value, max }, amount) {
  return Math.min(max, Math.max(0, value - amount));
}
