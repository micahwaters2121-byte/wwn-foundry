/**
 * Crafting, spell research and other long projects: what each one costs, how
 * long it takes and what check finishes it. Pure functions, no Foundry APIs.
 */
import { isRangedWeapon } from "./attack.mjs";

export const HOUR = 1 / 24;
export const WEEK = 7;
export const MONTH = 30;

/** Mundane crafting: time per item by how much work the item is. */
export const CRAFT_SIZES = { simple: HOUR, crafted: 1, major: WEEK };

/** Checks for work outside the crafter's usual trade. */
export const UNUSUAL_DIFFICULTIES = [7, 9, 11];

/** Magic items: difficulty and cost by tier (low, middle, high), and time. */
export const MAGIC_TYPES = {
  single: { difficulty: [8, 9, 10], cost: [250, 1000, 2500], days: WEEK, permanent: false },
  charged: { difficulty: [9, 10, 11], cost: [5000, 12500, 25000], days: MONTH, permanent: false },
  minor: { difficulty: [10], cost: [12500], days: MONTH, permanent: true },
  significant: { difficulty: [12], cost: [50000], days: 3 * MONTH, permanent: true },
  powerful: { difficulty: [14], cost: [250000], days: 6 * MONTH, permanent: true }
};

/** Spell research by spell level (index 0 = level 1). */
export const RESEARCH = [
  { lab: 50000, materials: 25000, days: MONTH },
  { lab: 125000, materials: 50000, days: 2 * MONTH },
  { lab: 250000, materials: 100000, days: 4 * MONTH },
  { lab: 500000, materials: 200000, days: 8 * MONTH },
  { lab: 1000000, materials: 400000, days: 24 * MONTH }
];

const plan = p => ({
  days: 0, materials: 0, lab: 0, salvage: 0, difficulty: null, bonus: 0,
  skill: "Craft", attributes: ["int", "dex"], components: false, rushDifficulty: null, ...p
});

/** Making ordinary or masterwork gear. An Artisan works in any trade, and never fails at masterwork from level 2 (p.22). */
export function planMundane({ price = 0, quantity = 1, size = "crafted", masterwork = false, bundled = false, unusual = null, rushed = false, assistant = false, artisan = 0 }) {
  const batches = size === "simple" && bundled ? Math.ceil(quantity / 6) : quantity;
  return plan({
    days: CRAFT_SIZES[size] * batches * (masterwork ? 2 : 1),
    materials: price * quantity * (masterwork ? 10 : 0.5),
    difficulty: masterwork ? (artisan >= 2 ? null : 10) : (artisan ? null : unusual || null),
    rushDifficulty: rushed ? (assistant ? 7 : 9) : null
  });
}

/** Creating a magic item. A creation difficulty and cost from the item itself wins over the tier. */
export function planMagic({ type = "single", tier = 0, doses = 1, apprentice = false, difficulty = null, cost = null }) {
  const t = MAGIC_TYPES[type] ?? MAGIC_TYPES.single;
  const i = Math.min(tier, t.cost.length - 1);
  const extra = type === "single" ? ({ 2: 1, 4: 2 }[doses] ?? 0) : 0;
  return plan({
    days: t.days, materials: cost || t.cost[i], difficulty: (difficulty || t.difficulty[i]) + extra,
    bonus: apprentice ? 1 : 0, skill: "Magic", attributes: ["int"], components: t.permanent
  });
}

/** Researching a brand-new spell. Doubling the materials halves the time. */
export function planResearch({ level = 1, hasLab = false, doubleMaterials = false, apprentice = false, specialist = false }) {
  const r = RESEARCH[Math.min(5, Math.max(1, level)) - 1];
  return plan({
    days: r.days / (doubleMaterials ? 2 : 1),
    materials: r.materials * (doubleMaterials ? 2 : 1),
    lab: hasLab ? 0 : r.lab,
    difficulty: 10 + level, bonus: (apprentice ? 1 : 0) + (specialist ? 1 : 0),
    skill: "Magic", attributes: ["int"]
  });
}

/** Learning a known spell from a teacher or a grimoire: no check, only time. */
export function planLearn({ level = 1, magicSkill = 0 }) {
  return plan({ days: Math.max(1, (level - Math.max(0, magicSkill)) * WEEK), skill: "Magic", attributes: ["int"] });
}

/** Craft level for making and maintaining modifications: an Artisan counts one higher, up to 5. */
export function modificationCraft(craft, artisan = 0) {
  return artisan && craft >= 0 ? Math.min(5, craft + 1) : craft;
}

/**
 * Installing an equipment modification. An Artisan saves a unit of salvage, down to
 * one; at level 2 an item's first modification costs half the silver, and once a
 * month another unit can be saved, down to none.
 * @param {object} opts
 * @param {number} [opts.artisan]  level of the Artisan focus
 * @param {boolean} [opts.first]  the item has no modifications yet
 * @param {boolean} [opts.saveSalvage]  use the once a month saving
 */
export function planModification({ craft = 1, salvage = 0, cost = 0, assistant = false, fullTime = false, artisan = 0, first = false, saveSalvage = false }) {
  let units = Number(salvage) || 0;
  if (artisan && units > 1) units -= 1;
  if (artisan >= 2 && saveSalvage && units > 0) units -= 1;
  return plan({
    days: craft * WEEK / (assistant ? 2 : 1) / (fullTime ? 2 : 1),
    materials: artisan >= 2 && first ? cost / 2 : cost, salvage: units
  });
}

/** How much of a modification's Armor Class counts when magic and other modifications together stop at +3. */
export function armorBonusLeft(already, extra) {
  return extra > 0 ? Math.max(0, Math.min(extra, 3 - already)) : extra;
}

/** Any other long project: the GM sets the time and, if wanted, a check. */
export function planCustom({ days = WEEK, difficulty = null, skill = "Craft", cost = 0 }) {
  return plan({ days, difficulty: difficulty || null, skill, materials: cost, attributes: ["str", "dex", "con", "int", "wis", "cha"] });
}

/** Brewing one dose of an alchemical work: an Int/Alchemy check at its own difficulty, cost and time. */
export function planAlchemy({ difficulty = 10, cost = 0, days = 1 }) {
  return plan({ days: Number(days) || 1, difficulty: Number(difficulty) || 10, skill: "Alchemy", materials: Number(cost) || 0, attributes: ["int"] });
}

/**
 * Does a modification suit an item? `applies` lists what it goes on: weapon,
 * melee, ranged (thrown or projectile), thrown, projectile, armor, shield or gear.
 * Without a list, its bonuses say whether it is for weapons or armor.
 */
export function modificationFits(mod, item) {
  let applies = Array.from(mod?.applies ?? []);
  if (!applies.length) {
    if (mod?.hitBonus || mod?.damageBonus) applies = ["weapon"];
    else if (mod?.ac || mod?.encumbrance) applies = ["armor"];
    else return true;
  }
  const s = item.system ?? {};
  const kinds = [item.type];
  if (item.type === "weapon") {
    if (isRangedWeapon(s)) kinds.push("projectile", "ranged");
    else {
      kinds.push("melee");
      if (s.range?.max > 0) kinds.push("thrown", "ranged");
    }
  }
  // A shield is not a suit of armor.
  if (item.type === "armor" && s.category === "shield") kinds[0] = "shield";
  return applies.some(a => kinds.includes(a));
}

/** Modifications a crafter can keep working. Needs an Expert, or the Artisan focus. */
export function maintenanceScore({ craft = -1, intMod = 0, conMod = 0, expert = false, artisan = 0 }) {
  if (!(expert || artisan) || craft < 0) return 0;
  return Math.max(0, intMod + conMod + 3 * modificationCraft(craft, artisan));
}

/** Modifications on a list that need maintaining; some are fitted so well that they never do. */
export function maintenanceUsed(modifications = []) {
  return Array.from(modifications).filter(m => !m.noMaintenance).length;
}

/** Progress of a project as a whole percentage. */
export function progressPct({ daysDone, daysNeeded }) {
  if (!(daysNeeded > 0)) return 100;
  return Math.max(0, Math.min(100, Math.floor(daysDone / daysNeeded * 100 + 1e-6)));
}

/** Can the project be finished now? Float slack covers hours stored as fractions of a day. */
export function isReady(p) {
  const active = p.state === "active" || p.state === "paused";
  return active && p.daysDone >= p.daysNeeded - 1e-6 && (!p.needsParts || !!p.hasParts);
}

/** Add worked time to every active project; returns the new list and those that just finished. */
export function advanceProjects(projects, days) {
  const finished = [];
  const list = projects.map(p => {
    if (p.state !== "active" || p.daysDone >= p.daysNeeded - 1e-6 && days > 0) return p;
    const daysDone = Math.max(0, Math.min(p.daysNeeded, p.daysDone + days));
    const next = { ...p, daysDone };
    if (daysDone >= p.daysNeeded - 1e-6 && days > 0) finished.push(next);
    return next;
  });
  return { list, finished };
}

/** Sides of the die rolled for a flaw. */
export const FLAW_DICE = { magic: 12, research: 10 };

/**
 * What a rolled flaw does to the project itself. Everything else about a flaw
 * is up to the GM.
 */
export function flawEffect(kind, roll) {
  const die = FLAW_DICE[kind];
  return {
    lost: roll === die,
    resetBonus: kind === "research" && roll === 3,
    raiseLevel: kind === "research" && roll === 8
  };
}

/** Carry on after a failure by accepting a flaw: half the time again, and a growing bonus. */
export function acceptFlaw(project, roll) {
  const effect = flawEffect(project.kind, roll);
  if (effect.lost) return { ...project, state: "lost" };
  const next = {
    ...project, state: "active", daysDone: 0, daysNeeded: project.baseDays / 2,
    retryBonus: effect.resetBonus ? 0 : (project.retryBonus ?? 0) + 1
  };
  if (effect.raiseLevel) {
    const level = project.data?.level ?? 1;
    next.data = { ...project.data, level: Math.min(6, level + 1), firstLevel: project.data?.firstLevel ?? level };
  }
  return next;
}

/**
 * Start again after a failure: full time, and the money is spent anew. Fetched parts
 * are kept. Flaws go, and so does a spell level that one of them raised.
 */
export function startOver(project) {
  const next = { ...project, state: "active", daysDone: 0, daysNeeded: project.baseDays, retryBonus: 0, flaws: [] };
  if (project.data?.firstLevel) next.data = { ...project.data, level: project.data.firstLevel };
  return next;
}

/** "3 days", "2 weeks", "8 hours": the largest unit that divides evenly enough to read. */
export function timeParts(days) {
  if (days < 1 - 1e-6) return { unit: "hours", n: Math.max(1, Math.round(days * 24)) };
  const d = Math.round(days * 10) / 10;
  if (d >= MONTH && d % MONTH === 0) return { unit: "months", n: d / MONTH };
  if (d >= WEEK && d % WEEK === 0) return { unit: "weeks", n: d / WEEK };
  return { unit: "days", n: d };
}

/**
 * Pay a silver cost from a purse, making change (1 gp = 10 sp = 100 cp).
 * @returns {{gp:number, sp:number, cp:number}|null} the purse afterwards, or null if it is short
 */
export function payFromPurse({ gp = 0, sp = 0, cp = 0 }, cost) {
  let due = Math.max(0, Math.ceil(cost * 10 - 1e-6));
  if (gp * 100 + sp * 10 + cp < due) return null;
  const purse = { gp, sp, cp };
  for (const [coin, value] of [["sp", 10], ["gp", 100], ["cp", 1]]) {
    const n = Math.min(purse[coin], Math.floor(due / value));
    purse[coin] -= n;
    due -= n * value;
  }
  if (due > 0) {
    const [coin, value] = purse.sp > 0 ? ["sp", 10] : ["gp", 100];
    purse[coin] -= 1;
    purse.sp += Math.floor((value - due) / 10);
    purse.cp += (value - due) % 10;
  }
  return purse;
}
