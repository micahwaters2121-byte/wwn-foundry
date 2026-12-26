/** When creatures check Morale and Instinct in a fight. Pure functions, no Foundry APIs. */

/** Creatures with at least this Instinct count as undisciplined for the second-round check. */
export const UNDISCIPLINED = 5;

/**
 * New reasons for one side to check Morale.
 * first: the first member of a group is out. losing: half the group is out, or
 * a creature fighting alone is at half its hit points.
 * @param {Array<{defeated:boolean, hp:number, maxHp:number}>} members  the whole side
 * @param {{first?:boolean, losing?:boolean}} done  reasons already checked this fight
 */
export function moraleTriggers(members, done = {}) {
  const out = members.filter(m => m.defeated).length;
  const standing = members.length - out;
  if (!standing) return [];
  const reasons = [];
  if (members.length > 1 && out >= 1 && !done.first) reasons.push("first");
  const losing = members.length > 1
    ? out >= members.length / 2
    : members[0].maxHp > 0 && members[0].hp <= members[0].maxHp / 2;
  if (losing && !done.losing) reasons.push("losing");
  return reasons;
}

/** Which kind of instinctive behaviour suits a creature, from its type and name. */
export function instinctKind({ type = "", name = "", instinct = 5, caster = false }) {
  const text = `${type} ${name}`.toLowerCase();
  const has = (...words) => words.some(w => new RegExp(`\\b${w}`).test(text));
  if (has("undead", "zombie", "skeleton", "ghoul", "wight", "wraith", "lich")) return "undead";
  if (has("automaton", "construct", "golem", "robot", "elemental\\b")) return "automaton";
  if (has("insect", "vermin", "spider", "ooze", "slime", "swarm", "worm", "plant", "fung")) return "insect";
  if (has("hound", "warhorse", "trained")) return "trainedBeast";
  if (has("beast", "animal", "wolf", "bear", "predator", "monster", "aberration")) return instinct >= 6 ? "violentBeast" : "predator";
  if (has("dragon", "demon", "fiend", "devil", "titan", "god", "outsider", "arratu")) return "arrogant";
  if (caster || has("mage", "sorcer", "wizard", "witch", "necromancer")) return "caster";
  if (has("peaceful", "civilian", "commoner", "peasant", "merchant")) return "noncombatant";
  return "soldier";
}
