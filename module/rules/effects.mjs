/**
 * Rule effects that content modules attach to items, with no Foundry
 * dependency. An item's system.rules is a list of {key, value, text, minLevel}:
 * the key names a change the system knows how to make, value is its size, text
 * narrows it (a skill, a save, weapon words) and minLevel is the item level it
 * starts at. Keeping them as data means a new focus or art needs no code here.
 */
import { skillKey, splitList } from "./builder.mjs";

/** Item types whose rules apply to the character who owns them. */
const RULE_TYPES = ["focus", "art", "class", "heroic", "feature"];

/** Types with no level of their own: their minLevel is a character level. */
const LEVELLESS = ["art", "class", "heroic"];

/** Every rule in force: those of the owned items, at the level the item or its owner is at. */
export function activeRules(items = [], characterLevel = 1) {
  const out = [];
  for (const item of items) {
    if (!RULE_TYPES.includes(item.type)) continue;
    const level = LEVELLESS.includes(item.type) ? characterLevel : Number(item.system?.level) || 1;
    for (const r of item.system?.rules ?? []) {
      const minLevel = Number(r.minLevel) || 1;
      if (r.key && minLevel <= level) out.push({ key: r.key, value: Number(r.value) || 0, text: r.text ?? "", source: item.name, minLevel });
    }
  }
  return out;
}

/** Sum of a rule's values, optionally only where its text passes a test. */
export function ruleTotal(rules, key, test = () => true) {
  return (rules ?? []).reduce((n, r) => (r.key === key && test(r.text) ? n + r.value : n), 0);
}

/** The rule with this key that starts at the highest level reached, for rules that replace each other. */
export function topRule(rules, key) {
  return (rules ?? []).reduce((best, r) => (r.key === key && (r.minLevel ?? 1) >= (best?.minLevel ?? 0) ? r : best), null);
}

export function hasRule(rules, key) {
  return (rules ?? []).some(r => r.key === key);
}

/** The words of every rule with this key, as one list. */
export function ruleWords(rules, key) {
  return (rules ?? []).filter(r => r.key === key).flatMap(r => splitList(r.text)).map(w => w.toLowerCase());
}

/** Whether a name contains one of a rule's words. Blank text matches everything. */
export function nameMatches(text, name) {
  const words = splitList(text).map(w => w.toLowerCase());
  return !words.length || words.some(w => String(name ?? "").toLowerCase().includes(w));
}

/** A skill's level with rule bonuses, which never take it past level-4. Untrained skills stay untrained. */
export function effectiveSkill(rules, name, level) {
  if (level < 0) return level;
  const bonus = ruleTotal(rules, "skillBonus", t => skillKey(t) === skillKey(name));
  return bonus > 0 ? Math.max(level, Math.min(4, level + bonus)) : level + bonus;
}

/** Bonus on every check with a skill. */
export function checkBonus(rules, name) {
  return ruleTotal(rules, "checkBonus", t => skillKey(t) === skillKey(name));
}

/** Save bonuses: text names one save, or "all". */
export function saveRuleBonuses(rules) {
  const one = key => ruleTotal(rules, "save", t => ["all", key].includes(String(t).trim().toLowerCase()));
  return { physical: one("physical"), evasion: one("evasion"), mental: one("mental"), luck: one("luck") };
}

/**
 * Strength as encumbrance counts it. strengthAtLeast lifts it to a value, or to
 * the value in its text when Strength is that high already.
 */
export function gearStrength(rules, score) {
  let out = score;
  for (const r of rules ?? []) {
    if (r.key === "strengthAtLeast") out = Math.max(out, score >= r.value && Number(r.text) ? Number(r.text) : r.value);
  }
  return out + ruleTotal(rules, "strengthForGear");
}

/** Whether a rule makes this Readied item weigh nothing: worn armor by category, weapons by name. */
export function isWeightless(rules, item) {
  if (item.type === "armor") return (rules ?? []).some(r => r.key === "armorWeightless" && nameMatches(r.text, item.system.category));
  if (item.type === "weapon") return (rules ?? []).some(r => r.key === "weaponWeightless" && nameMatches(r.text, item.name));
  return false;
}

/** AC bonus for wearing armor of a category. */
export function armorRuleBonus(rules, category) {
  return ruleTotal(rules, "armorBonus", t => nameMatches(t, category));
}

/** Attributes a weapon may use: attackWith replaces the weapon's own, attackAlsoWith adds to them. */
export function attackAttributes(rules, own) {
  const instead = ruleWords(rules, "attackWith");
  return [...new Set([...(instead.length ? instead : own), ...ruleWords(rules, "attackAlsoWith")])];
}

/** Hit and damage changes for a weapon by its name. */
export function weaponRules(rules, name, { ranged = false } = {}) {
  return {
    hit: ruleTotal(rules, "weaponHit", t => nameMatches(t, name))
      + ruleTotal(rules, "otherWeaponHit", t => !nameMatches(t, name))
      + (ranged ? ruleTotal(rules, "rangedHit") : 0),
    damage: ruleTotal(rules, "weaponDamage", t => nameMatches(t, name))
  };
}

/** Skill check penalty from worn armor (p.35): medium armor's Encumbrance on Sneak, heavy armor's on Sneak and Exert. */
export function armorCheckPenalty(rules, skillName, armors) {
  const skill = skillKey(skillName);
  if (!["sneak", "exert"].includes(skill) || ruleWords(rules, "noArmorPenalty").some(w => skillKey(w) === skill)) return 0;
  const hinders = skill === "sneak" ? ["medium", "heavy"] : ["heavy"];
  return -Math.max(0, ...armors.filter(a => hinders.includes(a.system.category)).map(a => Number(a.system.encumbrance) || 0));
}

/** Attack bonus with a skill: expertAttackWith makes it no worse than a full Expert's, half the level rounded down. */
export function classAttackBonus(rules, skill, { attackBonus = 0, level = 1, bonus = 0 }) {
  return ruleWords(rules, "expertAttackWith").includes(skill) ? Math.max(attackBonus, Math.floor(level / 2) + bonus) : attackBonus;
}

/** Maximum hit points gained or lost per character level. */
export function hpPerLevel(rules) {
  return ruleTotal(rules, "hpPerLevel");
}

/** Extra damage to spellcasters: half the level, rounded up, in place of Killing Blow rather than on top of it. */
export function casterDamage(rules, level, fullWarrior = false) {
  return hasRule(rules, "casterDamage") && !fullWarrior ? Math.ceil(level / 2) : 0;
}

/** Shock after the target's own resistance: a reduction never takes it below 1. */
export function shockAfterResistance(value, change = 0) {
  return value > 0 && change ? Math.max(1, value + change) : value;
}
