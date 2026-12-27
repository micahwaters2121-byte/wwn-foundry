/**
 * Shoving, grappling, chases and hazards (WWN core rules, pp.43, 49 and 52): the
 * numbers, with nothing from Foundry.
 */

/** How the foe's size changes the attacker's skill checks when shoving or grappling. */
export const SIZE_PENALTY = { man: 0, large: -2, huge: -4 };

/** Whether the first side wins an opposed check. A tie goes to a player character over a creature, and otherwise changes nothing. */
export function beats(total, other, { pc = false, otherPc = false } = {}) {
  return total > other || (total === other && pc && !otherPc);
}

const MAX_FALL_DICE = 20;
const fullTens = feet => Math.max(0, Math.floor((Number(feet) || 0) / 10));

/** Dice of falling damage: 1d6 per 10 full feet, up to 20d6. Landing on spikes adds to that. */
export function fallDice(feet, { halved = false, spikes = 0 } = {}) {
  return Math.min(MAX_FALL_DICE, fullTens(halved ? feet / 2 : feet)) + Math.max(0, Number(spikes) || 0);
}

/** Difficulty of a controlled leap or skid: 7, and 1 more per 10 full feet. */
export const leapDifficulty = feet => 7 + fullTens(feet);

/** Rounds someone can go without air: their Constitution, or 10 for creatures; four times that if they keep still. */
export function airRounds(con, { still = false } = {}) {
  return (con ?? 10) * (still ? 4 : 1);
}

/** Damage each round without air: 1 per level or hit die. */
export const suffocationDamage = level => Math.max(1, Math.floor(Number(level) || 0));

/** What a poison does on a failed save: half the victim's maximum hit points, or all of them. */
export function poisonDamage(maxHp, deadly = false) {
  const max = Math.max(1, Number(maxHp) || 0);
  return deadly ? max : Math.max(1, Math.floor(max / 2));
}

/** Combat rounds in a minute. */
export const ROUNDS_PER_MINUTE = 10;

/** The best speed in a Move entry such as "30'" or "20', fly 60'". Null when there is none. */
export function speedOf(move) {
  if (typeof move === "number") return move;
  const numbers = String(move ?? "").match(/\d+/g);
  return numbers ? Math.max(...numbers.map(Number)) : null;
}

/** Which side has the slowest member: "party", "pursuers", or "" when neither does or it can't be told. */
export function slowestSide(party, pursuers) {
  const slowest = list => Math.min(...list.filter(n => n !== null));
  const a = slowest(party);
  const b = slowest(pursuers);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a === b) return "";
  return a < b ? "party" : "pursuers";
}

/**
 * Modifiers to both sides' checks when the party flees: +1 for the party if it is
 * outnumbered, a bonus for a good plan, and -2 for the side with the slowest member.
 */
export function chaseModifiers({ party, pursuers, plan = 0, slowest = "" }) {
  return {
    party: (party < pursuers ? 1 : 0) + (Number(plan) || 0) + (slowest === "party" ? -2 : 0),
    pursuers: slowest === "pursuers" ? -2 : 0
  };
}
