/**
 * Initiative rules, with no Foundry dependency.
 *
 * By default each side rolls 1d8 and adds the highest Dexterity modifier in
 * the group; NPCs usually add nothing. The PC side wins ties. Optionally each
 * combatant rolls individually.
 */

/** Small bonus that makes the PC side win initiative ties. */
export const PC_TIE_BREAK = 0.01;

/**
 * Which side a combatant fights on.
 * @param {{disposition:number, playerOwned:boolean}} c token disposition: 1 friendly, 0 neutral, -1 hostile, -2 secret
 * @returns {"party"|"neutral"|"hostile"}
 */
export function sideOf({ disposition, playerOwned }) {
  if (playerOwned || disposition === 1) return "party";
  if (disposition === 0) return "neutral";
  return "hostile";
}

/** A side's initiative modifier is the best among its members. */
export function sideModifier(modifiers) {
  return modifiers.length ? Math.max(...modifiers) : 0;
}

/** Final initiative value for a side's roll. */
export function sideInitiative(side, roll, modifier) {
  return roll + modifier + (side === "party" ? PC_TIE_BREAK : 0);
}
