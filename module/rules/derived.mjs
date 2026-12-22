/**
 * Derived-stat rules for Worlds Without Number, with no Foundry dependency.
 * Everything here is unit tested in tests/derived.test.mjs.
 */
import { attributeModifier } from "./attributes.mjs";

export const ATTRIBUTE_KEYS = ["str", "dex", "con", "int", "wis", "cha"];

/** Map of attribute key → modifier. */
export function attributeModifiers(scores) {
  return Object.fromEntries(ATTRIBUTE_KEYS.map(k => [k, attributeModifier(scores[k])]));
}

/**
 * Saving throw targets. Each is 16 minus level minus the best of two attribute
 * modifiers; Luck uses no attribute. Bonuses lower the target number.
 * @param {number} level
 * @param {Record<string, number>} mods attribute modifiers
 * @param {Partial<Record<string, number>>} [bonus] per-save bonuses
 */
export function savingThrows(level, mods, bonus = {}) {
  const base = 16 - level;
  const best = (a, b) => Math.max(mods[a] ?? 0, mods[b] ?? 0);
  return {
    physical: base - best("str", "con") - (bonus.physical ?? 0),
    evasion: base - best("int", "dex") - (bonus.evasion ?? 0),
    mental: base - best("wis", "cha") - (bonus.mental ?? 0),
    luck: base - (bonus.luck ?? 0)
  };
}

/** Maximum System Strain equals the Constitution score, plus any bonus. */
export function systemStrainMax(conScore, bonus = 0) {
  return conScore + bonus;
}

/**
 * Armor Class. Body armor (or 10 with none) and a shield do not stack: the
 * better of the two sets the base, and a shield adds +1 when the armor is
 * already as good or better than the shield. Dexterity modifier then applies.
 * natural is an innate AC used when it beats the armor worn.
 * @param {{armor?: number|null, shield?: number|null, dexMod: number, bonus?: number}} opts
 */
export function armorClass({ armor = null, shield = null, dexMod, bonus = 0, natural = null, armorBonus = 0 }) {
  let body = armor ?? 10;
  // Innate AC (Impervious Defense, Lizardmen) replaces worse armor; better armor may get a bonus.
  if (natural != null) body = armor != null && armor > natural ? armor + armorBonus : natural;
  let base = body;
  if (shield != null) base = shield > body ? shield : body + 1;
  return base + dexMod + bonus;
}

/**
 * Encumbrance state. Readied limit is half Strength (rounded down), Stowed
 * limit is Strength. bonus.readied adds to the Readied limit and bonus.move to
 * the speed of anyone who can still move. Up to +2 Readied / +4 Stowed over the limit slows to
 * 20 ft; up to +4 / +8 slows to 15 ft; beyond that the hero cannot move.
 * @returns {{readied: {value:number,max:number}, stowed: {value:number,max:number}, move: number, overloaded: boolean}}
 */
export function encumbrance(strScore, readied, stowed, bonus = {}) {
  const rMax = Math.floor(strScore / 2) + (bonus.readied ?? 0);
  const sMax = strScore;
  const rOver = Math.max(0, readied - rMax);
  const sOver = Math.max(0, stowed - sMax);
  // Each step allows 2 Readied or 4 Stowed extra; steps are shared.
  const steps = Math.max(Math.ceil(rOver / 2), Math.ceil(sOver / 4));
  const pace = [30, 20, 15][steps] ?? 0;
  const move = pace && Math.max(5, Math.floor((pace + (bonus.move ?? 0)) * (bonus.moveFactor ?? 1)));
  return {
    readied: { value: readied, max: rMax },
    stowed: { value: stowed, max: sMax },
    move,
    overloaded: steps > 2
  };
}

/**
 * Encumbrance a stack of items counts for. `perItem` groups several units into
 * one item (3 for bundles, 5 for Numerous weapons such as arrows).
 */
export function itemEncumbrance({ encumbrance: enc = 1, quantity = 1, perItem = 1 }) {
  if (enc <= 0 || quantity <= 0) return 0;
  return enc * Math.ceil(quantity / Math.max(1, perItem));
}

/** Every full 100 coins counts as one item. */
export function coinEncumbrance(totalCoins) {
  return Math.floor(Math.max(0, totalCoins) / 100);
}

/**
 * Hit bonus for a weapon: attack bonus + combat skill + best listed attribute
 * modifier. An untrained combat skill (level -1) gives -2 instead of a skill bonus.
 */
export function hitBonus({ attackBonus, skillLevel, attributeMods }) {
  const skill = skillLevel >= 0 ? skillLevel : -2;
  const attr = attributeMods.length ? Math.max(...attributeMods) : 0;
  return attackBonus + skill + attr;
}

/**
 * Base attack bonus from class progressions. Partial classes do not stack, so
 * the best bonus offered at the character's level wins. Two partial Warrior
 * classes make a full one: the bonus is the character's level.
 * @param {number} level
 * @param {Array<Array<{level:number, attackBonus:number}>>} progressions
 */
export function baseAttackBonus(level, progressions, partialWarriors = 0) {
  let best = partialWarriors >= 2 ? level : 0;
  for (const table of progressions) {
    const row = [...table].filter(r => r.level <= level).sort((a, b) => b.level - a.level)[0];
    if (row) best = Math.max(best, row.attackBonus);
  }
  return best;
}
