/**
 * Foci and class abilities that change rolls, with no Foundry dependency.
 * Foci are found by their name made into a slug ("Shocking Assault" →
 * "shocking-assault"), so homebrew copies with the book's names work too.
 * Each helper takes a map of focus key → level.
 */
import { nameMatches, topRule } from "./effects.mjs";
import { splitList } from "./builder.mjs";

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
 * Whether a character may take a focus: some need or bar an archetype, a class
 * or a low attribute, and some allow only one from their group.
 * @param {{system:object}} focus
 * @param {object} character
 * @param {Array<{archetype:string, name?:string}>} character.classes
 * @param {Array<{exclusive?:boolean, option?:string}>} character.foci  the other foci they have
 * @param {Record<string, number>|null} [character.mods]  attribute modifiers; without them maxMod is not checked
 */
export function canTakeFocus(focus, { classes = [], foci = [], mods = null }) {
  const { requires, excludes, requiresClass, maxMod, exclusive, option } = focus.system ?? {};
  if (requires && !classes.some(c => c.archetype === requires)) return false;
  if (excludes && classes.some(c => c.archetype === excludes)) return false;
  if (requiresClass && !classes.some(c => nameMatches(requiresClass, c.name))) return false;
  if (maxMod != null && mods && !Object.values(mods).some(m => m <= maxMod)) return false;
  return !exclusive || !foci.some(f => f.exclusive && f.option === option);
}

/** Whether a focus already owned may be taken again as a new one, for another skill or attribute. */
export function canRepeatFocus(focus) {
  return !!focus?.system?.repeatable;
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
 * @param {boolean} opts.thrown a weapon thrown at range
 * @param {{die:string|null, shock:object|null}|null} opts.unarmed a class's own unarmed damage, in place of Unarmed Combatant's
 * @param {Record<string, number>} opts.skills skill levels (punch, stab, shoot, magic; -1 untrained)
 * @param {number} opts.level character level
 * @param {boolean} opts.fullWarrior has the Killing Blow ability
 * @returns {{hit:number, damage:number, shock:number, shockAnyAC:boolean, die:string|null, unarmedShock:{value:number, ac:number}|null, notes:string[]}}
 */
export function attackAdjustments({ foci = {}, skill, ranged = skill === "shoot", thrown = false, skills = {}, level = 1, fullWarrior = false, unarmed = null }) {
  const out = { hit: 0, damage: 0, shock: 0, shockAnyAC: false, die: null, unarmedShock: null, notes: [] };
  const melee = !ranged && !thrown;
  const lvl = k => Math.max(0, skills[k] ?? -1);
  const kb = killingBlow(level, fullWarrior);
  if (kb) {
    out.damage += kb;
    out.shock += kb;
    out.notes.push("killing-blow");
  }
  // Weapons used with Magic count it in place of Stab or Shoot.
  const stab = lvl(skill === "magic" ? "magic" : "stab");
  const shoot = lvl(skill === "magic" ? "magic" : "shoot");
  // Armsmaster: melee and thrown weapons, never unarmed. Deadeye: ranged and thrown ones.
  // A thrown weapon gets one or the other, whichever does more.
  let arms = foci.armsmaster && skill !== "punch" && (!ranged || thrown);
  let deadeye = foci.deadeye && (ranged || thrown);
  if (arms && deadeye) {
    arms = stab + (foci.armsmaster >= 2 ? 1 : 0) >= shoot;
    deadeye = !arms;
  }
  if (arms) {
    out.damage += stab;
    out.shock += stab;
    out.notes.push("armsmaster");
    if (foci.armsmaster >= 2) {
      out.hit += 1;
      if (melee) out.shockAnyAC = true;
    }
  }
  if (deadeye) {
    out.damage += shoot;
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
  if (skill === "punch" && (unarmed?.die || unarmed?.shock)) {
    out.die = unarmed.die;
    out.unarmedShock = unarmed.shock;
  } else if (skill === "punch" && foci["unarmed-combatant"]) {
    const punch = Math.max(0, skills.punch ?? 0);
    out.die = UNARMED_DICE[Math.min(4, punch)];
    if (punch >= 1) out.unarmedShock = { value: punch, ac: 15 };
    out.notes.push("unarmed-combatant");
  }
  return out;
}

/** A class's own unarmed damage and Shock at this level (rules unarmedDamage and unarmedShock), or null. */
export function unarmedRules(rules) {
  const die = topRule(rules, "unarmedDamage")?.text.trim() || null;
  const shock = topRule(rules, "unarmedShock");
  if (!die && !shock) return null;
  return { die, shock: shock ? { value: shock.value, ac: Number(shock.text) || null } : null };
}

/**
 * Armor-free AC: Impervious Defense (15 + half level, rounded up), origins such
 * as Lizardmen (13, and +1 to better armor), and the naturalAC rule. Its text
 * adds "half" the level ("halfUp" rounds up); it is lost while wearing armor or
 * a shield unless the text also says "armored".
 * @returns {{natural:number|null, armorBonus:number}}
 */
export function naturalArmor(foci = {}, level = 1, rules = [], wearing = false) {
  let natural = null;
  const rule = topRule(rules, "naturalAC");
  const words = splitList(rule?.text).map(w => w.toLowerCase());
  if (rule && (!wearing || words.includes("armored"))) {
    natural = rule.value + (words.includes("half") ? Math.floor(level / 2) : words.includes("halfup") ? Math.ceil(level / 2) : 0);
  }
  let armorBonus = 0;
  if (foci["impervious-defense"]) natural = Math.max(natural ?? 0, 15 + Math.ceil(level / 2));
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
 * @param {Array<string|{skill:string, level:number}>} specialties skills picked for Specialist, each with its own level
 */
export function skillDice(foci, skillName, specialties = []) {
  const name = String(skillName ?? "").toLowerCase();
  const spec = Math.max(0, ...specialties
    .filter(s => String(s.skill ?? s).toLowerCase() === name).map(s => (foci.specialist ? s.level ?? foci.specialist : 0)));
  if (spec >= 2) return "4d6kh2";
  if (spec || (foci["gifted-chirurgeon"] && name === "heal")) return "3d6kh2";
  return "2d6";
}

/** The skills a character is a Specialist in. Other foci may name a skill too, and don't count. */
export function specialistSkills(items) {
  return items.filter(i => i.type === "focus" && i.system.skill && focusKey(i.name) === "specialist")
    .map(i => ({ skill: i.system.skill, level: Number(i.system.level) || 1 }));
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

/**
 * Execution Attacks with Sniper's Eye (bow, hurlant or thrown weapon): level 1 rolls the
 * skill check on 3d6 keeping the best two; level 2 never misses, gives the target -4 more
 * on its save, and a target that saves still takes double damage.
 */
export function executionAdjustments(foci = {}, ranged = false) {
  const sniper = ranged ? (foci["snipers-eye"] ?? 0) : 0;
  return {
    dice: sniper >= 1 ? "3d6kh2" : null,
    autoHit: sniper >= 2,
    savePenalty: sniper >= 2 ? 4 : 0,
    doubleOnSave: sniper >= 2
  };
}

/**
 * Screen Ally with Valiant Defender: +2 on the skill check and one more attacker
 * screened at level 1; at level 2 the round's first check succeeds and the screener
 * gains +2 AC.
 */
export function screenAdjustments(foci = {}) {
  const level = foci["valiant-defender"] ?? 0;
  return { checkBonus: level >= 1 ? 2 : 0, extraAttackers: level >= 1 ? 1 : 0, firstSucceeds: level >= 2, ac: level >= 2 ? 2 : 0 };
}

/**
 * Unarmed Combatant level 2: a Punch attack that misses still does an unmodified 1d6.
 * Classes with their own unarmed damage don't use the focus.
 */
export function unarmedMissDamage(foci = {}, skill, unarmed = null) {
  return !unarmed && skill === "punch" && (foci["unarmed-combatant"] ?? 0) >= 2 ? "1d6" : null;
}

/**
 * Whether a character can cast or use arts in their armor. Without Armored Magic a
 * Mage can't; at level 1 armor of Encumbrance 2 or less is fine, and a shield is
 * fine if the other hand is free; at level 2 any armor is fine.
 * @param {object} foci
 * @param {{encumbrance:number, worn?:boolean, shield:boolean}} worn  heaviest worn armor (even weightless armor counts) and whether a shield is readied
 * @returns {"ok"|"armor"|"shield"} why casting is hindered, or "ok"
 */
export function armoredCasting(foci = {}, { encumbrance = 0, worn = encumbrance > 0, shield = false } = {}) {
  const level = foci["armored-magic"] ?? 0;
  if (level >= 2) return "ok";
  if (level >= 1 ? encumbrance > 2 : worn) return "armor";
  if (shield && level < 1) return "shield";
  return "ok";
}

/**
 * Penalty for attacking at range with a foe in melee reach: -4, or null when it
 * can't be done at all (two-handed ranged weapons). Deadeye 1 may fire those at -4 and
 * Deadeye 2 takes no penalty; Close Combatant throws knife-sized weapons freely.
 * @param {Record<string, number>} foci
 * @param {{ranged:boolean, thrown?:boolean, twoHanded?:boolean, small?:boolean}} attack
 */
export function meleeRangePenalty(foci = {}, { ranged = false, thrown = false, twoHanded = false, small = false }) {
  if (!ranged && !thrown) return 0;
  if ((foci.deadeye ?? 0) >= 2 || (thrown && small && foci["close-combatant"])) return 0;
  return ranged && twoHanded && !foci.deadeye ? null : -4;
}

/** Dual wielding (p.43): Stab-1 or better and two one-handed weapons, never unarmed. */
export const DUAL_WIELD = { hit: -1, damage: 2 };
export function canDualWield(stabLevel, weapon) {
  return stabLevel >= 1 && weapon.system.skill !== "punch" && !hasTrait(weapon, "2H");
}

/** Whether a weapon has a trait such as "T" or "2H". */
export function hasTrait(weapon, trait) {
  return [...(weapon?.system?.traits ?? [])].some(t => String(t).toUpperCase() === trait.toUpperCase());
}

/** Lucky (level 1): once a week, a blow or effect that would kill, mortally wound or disable fails. */
export const LUCKY_WEEK = 7 * 24 * 60 * 60;
export function luckyReady(foci = {}, lastUsed = null, now = 0) {
  if (!foci.lucky) return false;
  return lastUsed === null || lastUsed === undefined || now - lastUsed >= LUCKY_WEEK;
}

/** Lucky (level 2): trust to luck once a session; 2 or more on 1d6 helps, 1 makes it worse. */
export function trustToLuck(roll) {
  return roll >= 2 ? "fortunate" : "worse";
}
