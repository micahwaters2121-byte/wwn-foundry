/**
 * Foci and class abilities that change rolls, with no Foundry dependency.
 * Foci are found by their name made into a slug ("Shocking Assault" →
 * "shocking-assault"), so homebrew copies with the book's names work too.
 * Each helper takes a map of focus key → level.
 */

/** "Sniper's Eye" → "snipers-eye". */
export function focusKey(name) {
  return String(name ?? "").toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

/** Focus key → level, from focus items ({name, system:{level}}). */
export function focusLevels(foci) {
  const out = {};
  for (const f of foci) {
    const key = focusKey(f.name);
    out[key] = Math.max(out[key] ?? 0, Number(f.system?.level) || 1);
  }
  return out;
}

/** Whether a focus stops at level 1: it describes its first level and has nothing for a second. */
export function singleLevel(system) {
  const blank = html => !String(html ?? "").replace(/<[^>]*>|&nbsp;/g, "").trim();
  return !blank(system?.levels?.one) && blank(system?.levels?.two);
}

/**
 * Whether a character may take a focus: some need an archetype, and some allow
 * only one from their group.
 * @param {{system:object}} focus
 * @param {{classes:Array<{archetype:string}>, foci:Array<{exclusive?:boolean, option?:string}>}} character
 */
export function canTakeFocus(focus, { classes = [], foci = [] }) {
  const { requires, exclusive, option } = focus.system ?? {};
  if (requires && !classes.some(c => c.archetype === requires)) return false;
  return !exclusive || !foci.some(f => f.exclusive && f.option === option);
}

/** Foci that name a combat skill let some classes use another: "Stab" → "Stab or Magic". */
export function focusBonusSkill(focus, classes = []) {
  const other = classes.map(c => c.combatSkill).find(Boolean);
  return other && ["armsmaster", "deadeye"].includes(focusKey(focus.name)) ? `${focus.bonusSkill} or ${other}` : focus.bonusSkill;
}

/** Killing Blow (full Warrior): half the character level, rounded up, to damage and Shock. */
export function killingBlow(level, fullWarrior) {
  return fullWarrior ? Math.ceil(level / 2) : 0;
}

/** Unarmed Combatant damage die by Punch level (p.26). */
const UNARMED_DICE = ["1d6", "1d8", "1d10", "1d12", "1d12 + 1"];

/**
 * Attack changes from foci and Killing Blow.
 * @param {object} opts
 * @param {Record<string, number>} opts.foci focus key → level
 * @param {"punch"|"stab"|"shoot"|"magic"} opts.skill the weapon's combat skill
 * @param {boolean} opts.ranged a ranged weapon; follows from the skill unless that is Magic
 * @param {boolean} opts.thrown a melee weapon thrown at range
 * @param {Record<string, number>} opts.skills skill levels (punch, stab, shoot, magic; -1 untrained)
 * @param {number} opts.level character level
 * @param {boolean} opts.fullWarrior has the Killing Blow ability
 * @returns {{hit:number, damage:number, shock:number, shockAnyAC:boolean, die:string|null, unarmedShock:{value:number, ac:number}|null, notes:string[]}}
 */
export function attackAdjustments({ foci = {}, skill, ranged = skill === "shoot", thrown = false, skills = {}, level = 1, fullWarrior = false }) {
  const out = { hit: 0, damage: 0, shock: 0, shockAnyAC: false, die: null, unarmedShock: null, notes: [] };
  const melee = !ranged && !thrown;
  const lvl = k => Math.max(0, skills[k] ?? -1);
  const kb = killingBlow(level, fullWarrior);
  if (kb) {
    out.damage += kb;
    out.shock += kb;
    out.notes.push("killing-blow");
  }
  if (foci.armsmaster && !ranged) {
    // Weapons used with Magic count it in place of Stab or Shoot.
    const stab = lvl(skill === "magic" ? "magic" : "stab");
    out.damage += stab;
    out.shock += stab;
    out.notes.push("armsmaster");
    if (foci.armsmaster >= 2) {
      out.hit += 1;
      if (melee) out.shockAnyAC = true;
    }
  }
  if (foci.deadeye && ranged) {
    out.damage += lvl(skill);
    out.notes.push("deadeye");
  }
  if (melee && foci["close-combatant"] >= 2) {
    out.shockAnyAC = true;
    out.notes.push("close-combatant");
  }
  if (melee && foci["shocking-assault"]) {
    out.shockAnyAC = true;
    if (foci["shocking-assault"] >= 2) out.shock += 2;
    out.notes.push("shocking-assault");
  }
  if (skill === "punch" && foci["unarmed-combatant"]) {
    const punch = Math.max(0, skills.punch ?? 0);
    out.die = UNARMED_DICE[Math.min(4, punch)];
    if (punch >= 1) out.unarmedShock = { value: punch, ac: 15 };
    out.notes.push("unarmed-combatant");
  }
  return out;
}

/**
 * Armor-free AC from foci: Impervious Defense (15 + half level, rounded up)
 * and origins such as Lizardmen (13, and +1 to better armor).
 * @returns {{natural:number|null, armorBonus:number}}
 */
export function naturalArmor(foci = {}, level = 1) {
  let natural = null;
  let armorBonus = 0;
  if (foci["impervious-defense"]) natural = 15 + Math.ceil(level / 2);
  if (foci.lizardmen) {
    natural = Math.max(natural ?? 0, 13);
    armorBonus = 1;
  }
  return { natural, armorBonus };
}

/**
 * Dice for a skill check. Specialist: 3d6 drop lowest for the chosen skill, 4d6
 * keep two at level 2. Gifted Chirurgeon: Heal checks roll 3d6 drop lowest.
 * @param {Record<string, number>} foci
 * @param {string} skillName
 * @param {string[]} specialties skills picked for Specialist
 */
export function skillDice(foci, skillName, specialties = []) {
  const name = String(skillName ?? "").toLowerCase();
  const spec = foci.specialist && specialties.some(s => s.toLowerCase() === name);
  if (spec && foci.specialist >= 2) return "4d6kh2";
  if (spec || (foci["gifted-chirurgeon"] && name === "heal")) return "3d6kh2";
  return "2d6";
}

/** Polymath: non-combat skills count as at least level-0 (level-1 at Polymath 2) for checks. */
export function polymathLevel(foci, skillLevel, combat) {
  if (!foci.polymath || combat) return skillLevel;
  return Math.max(skillLevel, foci.polymath - 1);
}

/**
 * Initiative changes from Alert: roll two dice and keep the best when rolling
 * individually, +1 to the side's roll, and at level 2 acting first.
 */
export const ALERT_FIRST = 50;
export function initiativeAdjustments(foci = {}) {
  if (!foci.alert) return { die: "1d8", sideBonus: 0, first: 0 };
  return { die: "2d8kh", sideBonus: 1, first: foci.alert >= 2 ? ALERT_FIRST : 0 };
}

/** Save bonus against hostile magic: Nullifier, and the Dwarf origin's resistance (+2, not stacking). */
export function magicSaveBonus(foci = {}) {
  return foci.nullifier || foci["origin-dwarf"] ? 2 : 0;
}

/** Extra maximum hit points per level: Die Hard +2, and the Dwarf origin's +1 to each hit die. */
export function dieHardHp(foci = {}, levels = 1) {
  return ((foci["die-hard"] ? 2 : 0) + (foci["origin-dwarf"] ? 1 : 0)) * levels;
}

/** Origins whose nature costs them -2 on Mental saving throws (Halfmen, Houri, Drudges). */
const MENTAL_PENALTY = ["origin-halfman", "origin-houri", "origin-drudge"];

/** Save bonuses from foci, in the form of system.bonuses.saves (negative is a penalty). */
export function focusSaveBonuses(foci = {}) {
  return { mental: MENTAL_PENALTY.some(k => foci[k]) ? -2 : 0 };
}
