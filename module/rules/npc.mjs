import { parseShock, resolveWeaponShock, weaponItemShock } from "./attack.mjs";

/**
 * Damage and Shock for a creature attacking with one of its weapon items.
 * A stat line written with "Wpn" (e.g. "Wpn+1", Shock "Wpn+1/15") applies its
 * bonus to the weapon; any other stat line belongs to the creature's natural
 * attack, so the weapon's own damage and Shock are used as they are.
 * @param {{damage:string, shock:string}} stat   the NPC's stat line
 * @param {{damage:string, shock:{value:number, ac:number}}} weapon
 * @param {number} [bonus]   the weapon's own damage and Shock bonus
 */
export function npcWeaponParts(stat, weapon, bonus = 0) {
  const statDamage = String(stat.damage ?? "");
  const base = /wpn/i.test(statDamage)
    ? statDamage.replace(/wpn/gi, `(${weapon.damage})`)
    : weapon.damage;
  const damageFormula = bonus ? `${base} + ${bonus}` : base;
  const statShock = parseShock(stat.shock);
  const shock = statShock?.weapon
    ? resolveWeaponShock(statShock, weapon.shock)
    : weaponItemShock(weapon.shock);
  if (shock && bonus) shock.value += bonus;
  return { damageFormula, shock };
}
