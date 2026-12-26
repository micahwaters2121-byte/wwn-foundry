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

import { shockAfterResistance } from "./effects.mjs";

/** Status set by the Total Defense combat action. */
export const TOTAL_DEFENSE = "wwn-total-defense";

/**
 * Parse an NPC Shock entry such as "2/13", "2/AC 13", "1/-" or "-".
 * A dash after the slash means the Shock applies against any AC (ac: null).
 * "Wpn", "Wpn+1" or "Wpn+4/-" mean the creature's weapon Shock plus a bonus:
 * those return {weapon: true, bonus, ac} with ac only when the entry gives one.
 * @returns {{value:number, ac:number|null}|{weapon:true, bonus:number, ac?:number|null}|null}
 */
export function parseShock(text) {
  const str = String(text ?? "").trim();
  const wpn = str.match(/^wpn\s*([+-]\s*\d+)?\s*(?:\/\s*(?:AC\s*)?(\d+|[-\u2013\u2014]))?$/i);
  if (wpn) {
    const out = { weapon: true, bonus: wpn[1] ? Number(wpn[1].replace(/\s/g, "")) : 0 };
    if (wpn[2]) out.ac = /\d/.test(wpn[2]) ? Number(wpn[2]) : null;
    return out;
  }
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
 * @param {number} [opts.bonus]       extra damage and Shock against this target alone
 * @param {number} [opts.shockTaken]  the target's own change to Shock it takes, never below 1
 * @returns {{hit:boolean, damage:number, shock:boolean}}
 */
export function resolveAttack({ hitTotal, targetAC, damageTotal, shock = null, shockBonus = 0, melee = true, natural = null, bonus = 0, shockTaken = 0 }) {
  const hit = natural === 20 ? true : natural === 1 ? false : hitTotal >= targetAC;
  const shockDmg = melee ? shockAfterResistance(shockDamage({ shock, shockBonus: shockBonus + bonus, targetAC }), shockTaken) : 0;
  if (hit) {
    const rolled = Math.max(0, damageTotal + bonus);
    return { hit, damage: Math.max(rolled, shockDmg), shock: shockDmg > rolled };
  }
  return { hit, damage: shockDmg, shock: shockDmg > 0 };
}

/** Whether a weapon is a ranged one: Shoot weapons, and Magic ones with a range. */
export function isRangedWeapon(system) {
  return system.skill === "shoot" || (system.skill === "magic" && (system.range?.max ?? 0) > 0);
}

/** Damage after a multiplier from the chat card (half rounds down). */
export function scaleDamage(amount, multiplier) {
  return Math.max(0, Math.floor(amount * multiplier));
}

/** New HP after damage (positive) or healing (negative), clamped to 0..max. */
export function applyHp({ value, max }, amount) {
  return Math.min(max, Math.max(0, value - amount));
}

/**
 * Turn a weapon-based NPC Shock into a plain one, using the weapon's Shock.
 * @param {{weapon:true, bonus:number, ac?:number|null}} shock
 * @param {{value:number, ac:number}|null} weaponShock
 */
export function resolveWeaponShock(shock, weaponShock) {
  if (!shock?.weapon) return shock;
  if (!weaponShock || weaponShock.value <= 0) return null;
  return { value: weaponShock.value + shock.bonus, ac: "ac" in shock ? shock.ac : (weaponShock.ac > 0 ? weaponShock.ac : null) };
}

/**
 * A weapon item's Shock as an attack uses it. Shock AC 0 stands for "-" (any AC),
 * since no real weapon has a Shock AC of 0. Null when the weapon has no Shock.
 * @param {{value:number, ac:number}} shock
 */
export function weaponItemShock(shock) {
  if (!shock || shock.value <= 0) return null;
  return { value: shock.value, ac: shock.ac > 0 ? shock.ac : null };
}

/**
 * A weapon's own bonuses: enchantment on hit and damage (and Shock), plus
 * masterwork and modifications, which may add to only one. Neither total goes over +3.
 * @param {{system:object, flags?:object}} weapon
 */
export function weaponBonuses(weapon) {
  const magic = weapon.system?.magicBonus ?? 0;
  const flags = weapon.flags?.["wwn-auto"] ?? {};
  const capped = extra => Math.min(3, magic + (Number(extra) || 0));
  return { hit: capped(flags.hitBonus), damage: capped(flags.damageBonus) };
}
