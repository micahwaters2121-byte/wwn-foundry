/**
 * Pure character-creation rules used by the guided builder.
 * Nothing here touches Foundry, so it can be unit tested directly.
 */
import { attributeModifier } from "./attributes.mjs";

export const ATTRIBUTE_ORDER = ["str", "dex", "con", "int", "wis", "cha"];
export const PHYSICAL = ["str", "dex", "con"];
export const MENTAL = ["int", "wis", "cha"];
export const STANDARD_ARRAY = [14, 12, 11, 10, 9, 7];
export const COMBAT_SKILLS = ["Punch", "Shoot", "Stab"];
export const MAX_STARTING_SKILL = 1;
export const MAX_ATTRIBUTE = 18;

/** Normalise a skill name for comparison ("stab-0" → "stab"). */
export function skillKey(name) {
  return String(name ?? "").trim().replace(/-\d+$/, "").toLowerCase();
}

/**
 * Interpret one entry from a background's Growth or Learning table.
 * @returns {{type: "stat", amount: number, pool: "any"|"physical"|"mental"}
 *         | {type: "skill", name?: string, choose?: "any"|"combat"|"noncombat"|"nonmagic"}}
 */
export function parseTableEntry(text) {
  const t = String(text ?? "").trim();
  const stat = t.match(/^\+?(\d)\s+(any stat|physical|mental)$/i);
  if (stat) {
    const pool = stat[2].toLowerCase() === "any stat" ? "any" : stat[2].toLowerCase();
    return { type: "stat", amount: Number(stat[1]), pool };
  }
  if (/^any combat$/i.test(t)) return { type: "skill", choose: "combat" };
  if (/^any non-?combat$/i.test(t)) return { type: "skill", choose: "noncombat" };
  if (/^any skill$/i.test(t)) return { type: "skill", choose: "any" };
  if (/^any but magic$/i.test(t)) return { type: "skill", choose: "nonmagic" };
  return { type: "skill", name: t.replace(/-\d+$/, "") };
}

/** Attributes a stat bonus from a given pool may be added to. */
export function poolAttributes(pool) {
  if (pool === "physical") return PHYSICAL;
  if (pool === "mental") return MENTAL;
  return ATTRIBUTE_ORDER;
}

/**
 * Check how a Growth table stat bonus is split. A +2 may go on one attribute
 * or be split +1/+1 between two; a +1 goes on one attribute.
 * @param {{amount:number, pool:string}} bonus
 * @param {Record<string, number>} allocation  attribute key → points
 */
export function validStatAllocation(bonus, allocation) {
  const allowed = poolAttributes(bonus.pool);
  const entries = Object.entries(allocation).filter(([, v]) => v > 0);
  if (entries.some(([k]) => !allowed.includes(k))) return false;
  if (entries.some(([, v]) => !Number.isInteger(v))) return false;
  return entries.reduce((sum, [, v]) => sum + v, 0) === bonus.amount;
}

/**
 * One entry per bonus point: the attribute it was given to, or "" while unpicked.
 * Lets the builder show a dropdown per point instead of number boxes.
 * @param {number} amount
 * @param {Record<string, number>} [allocation]
 */
export function allocationPoints(amount, allocation = {}) {
  const picked = Object.entries(allocation).flatMap(([k, v]) => Array(Math.max(0, v | 0)).fill(k));
  return Array.from({ length: amount }, (_, i) => picked[i] ?? "");
}

/** Turn the per-point dropdown picks back into an allocation (attribute → points). */
export function allocationFromPicks(picks) {
  const out = {};
  for (const k of picks) if (k) out[k] = (out[k] ?? 0) + 1;
  return out;
}

/** Add allocated points to attribute scores, capping each at 18. */
export function applyStatBonus(scores, allocation) {
  const out = { ...scores };
  for (const [k, v] of Object.entries(allocation)) {
    if (k in out) out[k] = Math.min(MAX_ATTRIBUTE, out[k] + v);
  }
  return out;
}

/**
 * Record one skill pick. The first pick is level-0, the second level-1. A third
 * pick (or any pick of a skill already at the starting cap) can't be taken and
 * must be replaced by another skill below level-1.
 * @param {Map<string, {name: string, level: number}>} skills  keyed by skillKey
 * @returns {{ok: boolean, level?: number}}
 */
export function addSkillPick(skills, name) {
  const key = skillKey(name);
  if (!key) return { ok: false };
  const current = skills.get(key);
  if (!current) {
    skills.set(key, { name: titleCase(name), level: 0 });
    return { ok: true, level: 0 };
  }
  if (current.level >= MAX_STARTING_SKILL) return { ok: false };
  current.level += 1;
  return { ok: true, level: current.level };
}

/** Skills a player may take in place of a pick that would exceed level-1. */
export function substituteChoices(skills, allSkills) {
  return allSkills.filter(n => (skills.get(skillKey(n))?.level ?? -1) < MAX_STARTING_SKILL);
}

function titleCase(name) {
  const s = String(name).trim().replace(/-\d+$/, "");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** "A, B, C" to ["A", "B", "C"]. */
export function splitList(text) {
  return String(text ?? "").split(",").map(t => t.trim()).filter(Boolean);
}

/** The art list a class picks from: its Art list field, or its name without "Partial". */
export function artList(c) {
  return traditionName(c).toLowerCase();
}

/** The class fields the rules read, from a class item or index entry. */
const CLASS_FIELDS = [
  "partial", "archetype", "spellcaster", "tradition", "bonusSkill", "artTradition", "grantedArts", "artPicks", "artSchedule",
  "spellsPerLevel", "artLevels", "perks", "excludes", "combatSkill", "hitDieFloor", "plainHitDie", "effortFromBonus", "casting", "castingTable"
];
export function classInfo({ uuid, name, system }) {
  return { uuid, name, ...Object.fromEntries(CLASS_FIELDS.map(k => [k, system[k]])) };
}

/** A class's tradition as shown to players: its Art list, or its name without "Partial". */
export function traditionName(c) {
  return String(c.artTradition || String(c.name ?? "").replace(/^Partial\s+/i, "")).trim();
}

/**
 * Traditions a focus can teach: spellcasting classes of the same size as the
 * character's own (full or partial), apart from what they have already.
 * @param {Array<object>} all  class info of every class there is
 * @param {Array<object>} own  the character's classes
 */
export function trainingChoices(all, own) {
  const partial = !own.some(c => c.spellcaster && !c.partial);
  const seen = new Set(own.map(artList));
  return all.filter(c => {
    if (!c.spellcaster || c.casting === "points" || !!c.partial !== partial || seen.has(artList(c))) return false;
    seen.add(artList(c));
    return true;
  });
}

/** An art's name without a "(Tradition)" suffix, lower-cased: "Healing Touch (Healer)" → "healing touch". */
export function baseArtName(name) {
  return String(name).replace(/\s*\([^)]*\)\s*$/, "").trim().toLowerCase();
}

/**
 * Art picks are counted by key: the art list ("high mage"), or the list and
 * what may be picked from it ("witch|healer, @curse", where @ names a group).
 */
function artPickKey(c, options = "") {
  const wanted = splitList(options).map(o => o.toLowerCase()).join(", ");
  return wanted ? `${artList(c)}|${wanted}` : artList(c);
}

/** The art list a pick key belongs to. */
export function artKeyList(key) {
  return String(key).split("|")[0];
}

/** Whether an art may be taken with a pick. */
export function artFitsPick(art, key) {
  const [list, options = ""] = String(key).split("|");
  if (String(art.system?.tradition ?? "").trim().toLowerCase() !== list) return false;
  const wanted = splitList(options);
  return !wanted.length || wanted.includes(baseArtName(art.name)) || wanted.includes(`@${String(art.system.group ?? "").toLowerCase()}`);
}

/**
 * Whether an art is open to a character: some need a character level, and some
 * need other arts first (names separated by commas).
 * @param {{system:object}} art
 * @param {{level:number, known:string[]}} character  known: names of the arts they have
 */
export function artOpen(art, { level = 1, known = [] } = {}) {
  if ((Number(art.system?.minLevel) || 1) > level) return false;
  const have = new Set(known.map(baseArtName));
  return splitList(art.system?.requiresArt).every(n => have.has(baseArtName(n)));
}

/** A class's scheduled arts at a level: names it simply gains, and picks to make. */
function scheduledArts(c, level) {
  const gained = [];
  const picks = [];
  for (const row of c.artSchedule ?? []) {
    if (Number(row.level) !== level) continue;
    const options = splitList(row.options);
    if (options.length === 1 && !options[0].startsWith("@")) gained.push(options[0]);
    else picks.push(artPickKey(c, row.options));
  }
  return { gained, picks };
}

/** Arts a class has from the start, by name. */
export function startingGrantedArts(c) {
  return [...splitList(c.grantedArts), ...scheduledArts(c, 1).gained];
}

/** First-level art picks per pick key: each class picks from its own list. */
export function artPicksByList(classes) {
  const out = {};
  const add = (key, n) => { if (n > 0) out[key] = (out[key] ?? 0) + n; };
  for (const c of classes) {
    for (const key of scheduledArts(c, 1).picks) add(key, 1);
    add(artList(c), Number(c.artPicks) || 0);
  }
  return out;
}

/** Whether a class brings its archetype's extras: bonus Focus, Expert skill point, Warrior hit points. */
const hasPerks = c => c.perks !== false;

/**
 * Archetypes (warrior / expert / mage) present in the chosen classes, and how
 * many are partial. Each class is {archetype, partial, spellcaster}.
 */
export function classSummary(classes) {
  const has = a => classes.some(c => c.archetype === a);
  const mages = classes.filter(c => c.archetype === "mage");
  const casterSlots = classes
    .filter(c => c.archetype === "mage" && c.spellcaster)
    .reduce((n, c) => n + (c.partial ? 2 : 4), 0);
  return {
    warrior: has("warrior"),
    expert: has("expert"),
    mage: has("mage"),
    warriorPerks: classes.some(c => c.archetype === "warrior" && hasPerks(c)),
    expertPerks: classes.some(c => c.archetype === "expert" && hasPerks(c)),
    // A full Mage, or two Partial Mages, use the Mage hit dice.
    mageOnly: mages.length > 0 && !has("warrior") && !has("expert"),
    startingSpells: Math.min(4, casterSlots),
    // Arts picked at first level, on top of the ones each class always gains.
    startingArts: Object.values(artPicksByList(classes)).reduce((a, b) => a + b, 0),
    grantedArts: classes.flatMap(startingGrantedArts)
  };
}

/**
 * Bonus added to each hit die: Warriors (full or partial) +2, pure Mages -1.
 * Some partial classes keep a plain 1d6 beside a Partial Warrior, and some are
 * never worse than 1d6.
 */
export function hitDieBonus(classes) {
  const s = classSummary(classes);
  const fullWarrior = classes.some(c => c.archetype === "warrior" && !c.partial);
  if (s.warriorPerks) return !fullWarrior && classes.some(c => c.plainHitDie) ? 0 : 2;
  if (s.mageOnly) return classes.some(c => c.hitDieFloor) ? 0 : -1;
  return 0;
}

/**
 * Hit point roll formula at a level: Nd6, plus the class bonus and the
 * Constitution modifier on each die. conMod overrides the score's modifier
 * (origin foci change it); bonus is a flat addition such as Heroic Resilience.
 */
export function hitPointFormula(level, classes, conScore, { conMod = null, bonus = 0 } = {}) {
  const perDie = hitDieBonus(classes) + (conMod ?? attributeModifier(conScore));
  const flat = perDie * level + bonus;
  if (flat === 0) return `${level}d6`;
  return `${level}d6 ${flat > 0 ? "+" : "-"} ${Math.abs(flat)}`;
}

/** Starting hit points: never below 1. */
export function startingHp(rollTotal) {
  return Math.max(1, rollTotal);
}

/** Level-up hit points: the new roll, or old maximum + 1 if that's higher. */
export function levelUpHp(oldMax, rollTotal) {
  return rollTotal > oldMax ? rollTotal : oldMax + 1;
}

/** Focus picks available at creation. */
export function startingFocusPicks(classes, { heroic = "" } = {}) {
  const s = classSummary(classes);
  // Heroic Adventurers get a free bonus Focus pick of any kind (p.357).
  return { any: heroic === "adventurer" ? 2 : 1, combat: s.warriorPerks ? 1 : 0, noncombat: s.expertPerks ? 1 : 0 };
}

/** Check a set of chosen focus levels against the available picks. */
export function validFocusPicks(picks, available) {
  // picks: [{combat: boolean, levels: number}]
  let combat = available.combat;
  let noncombat = available.noncombat;
  let any = available.any;
  for (const pick of picks) {
    for (let i = 0; i < pick.levels; i++) {
      if (pick.combat && combat > 0) combat--;
      else if (!pick.combat && noncombat > 0) noncombat--;
      else if (any > 0) any--;
      else return false;
    }
  }
  return picks.every(p => p.levels >= 1 && p.levels <= 2);
}

/** Total focus levels a set of picks spends. */
export function focusLevelsAvailable(available) {
  return available.any + available.combat + available.noncombat;
}

/** Starting silver if not taking an equipment package: 3d6 × 10. */
export const STARTING_SILVER_FORMULA = "3d6 * 10";

/**
 * The skills a bonus-skill entry lets the player choose between, or null when
 * it names one skill. "Punch or Stab" → ["Punch", "Stab"]; "Any Combat" → the
 * combat skills; "Any Non-combat" → everything but combat skills and Magic.
 */
export function bonusSkillOptions(text, allSkills, combatSkills = COMBAT_SKILLS) {
  const parsed = parseTableEntry(text);
  if (parsed.type !== "skill") return null;
  if (parsed.choose === "combat") return [...combatSkills];
  if (parsed.choose === "noncombat") {
    const excluded = new Set([...combatSkills, "Magic"].map(skillKey));
    return allSkills.filter(s => !excluded.has(skillKey(s)));
  }
  if (parsed.choose === "nonmagic") return allSkills.filter(s => skillKey(s) !== "magic");
  if (parsed.choose) return [...allSkills];
  const options = parsed.name.split(/\s+or\s+|\s*\/\s*/i).map(s => s.trim()).filter(Boolean);
  return options.length > 1 ? options : null;
}

/**
 * Silver left after buying a cart of {cost, quantity} lines, and whether the
 * purchase is affordable.
 */
export function cartTotal(cart = []) {
  return Math.round(cart.reduce((sum, line) => sum + (Number(line.cost) || 0) * (Number(line.quantity) || 1), 0) * 100) / 100;
}

export function silverAfterShopping(silver, cart = []) {
  const left = Math.round(((Number(silver) || 0) - cartTotal(cart)) * 100) / 100;
  return { total: cartTotal(cart), left, affordable: left >= 0 };
}

/**
 * Casters who learn from one class at a time, a new choice each level (p.55): the
 * classes to choose between, or an empty list when there is nothing to choose.
 */
export function spellClassChoices(classes) {
  const casters = classes.filter(c => c.spellcaster && Number(c.spellsPerLevel) > 0);
  return casters.length > 1 && casters.every(c => c.partial) ? casters : [];
}

/**
 * New spells and arts on reaching a level. Spells: the best spellsPerLevel of
 * the caster classes (two partial mages pick one class to learn from). Arts:
 * one pick from each class whose artLevels lists this level, and whatever its
 * schedule gives, which can be a named art gained without a pick.
 * @returns {{spells:number, arts:Object<string, number>, gained:Array<{name:string, list:string}>}}  arts by pick key
 */
export function levelUpMagic(classes, level) {
  const spells = Math.max(0, ...classes.filter(c => c.spellcaster).map(c => Number(c.spellsPerLevel) || 0));
  const arts = {};
  const gained = [];
  for (const c of classes) {
    const keys = splitList(c.artLevels).map(Number).includes(level) ? [artList(c)] : [];
    const scheduled = scheduledArts(c, level);
    for (const key of [...keys, ...scheduled.picks]) arts[key] = (arts[key] ?? 0) + 1;
    gained.push(...scheduled.gained.map(name => ({ name, list: artList(c) })));
  }
  return { spells, arts, gained };
}
