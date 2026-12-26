/**
 * Faction arithmetic: hit points, income, upkeep, attribute checks, attacks,
 * repair and goals. Pure functions with no Foundry calls.
 */
export const FACTION_STATS = ["cunning", "force", "wealth"];
export const MAGIC_RATINGS = ["none", "low", "medium", "high"];
export const ASSET_CATEGORIES = [...FACTION_STATS, "base"];

/** Rules a faction tag can switch on. Tag items list these ids in system.traits. */
export const FACTION_TRAITS = [
  "extraCunning", "extraForce", "extraWealth", "homeGround", "crushing", "resistMagic",
  "stealthPurchases", "cheapAssets", "overreach", "freeExpand", "doubleMove",
  "salvage", "autoRepair", "baseSurvives", "rerollAttack"
];

/** What the system can count toward a goal; "manual" goals are ticked by the GM. */
export const GOAL_METRICS = [
  "manual", "damage", "destroyCunning", "destroyForce", "destroyWealth", "destroyBase",
  "destroyFaction", "plantBase", "peacefulTurns"
];

const HP_VALUES = [0, 1, 2, 4, 6, 9, 12, 16, 20];
const XP_COSTS = [0, 0, 2, 4, 6, 9, 12, 16, 20];

/** Maximum hit points from the three attributes. */
export function factionMaxHp(stats) {
  return FACTION_STATS.reduce((sum, k) => sum + (HP_VALUES[stats[k]] ?? 0), 0);
}

/** XP to raise an attribute by one, or null at the maximum. */
export function attributeCost(rating) {
  return rating >= 8 ? null : XP_COSTS[rating + 1];
}

/** Treasure earned each turn: half Wealth plus a quarter of Force and Cunning, rounded up. */
export function factionIncome(stats, assets = []) {
  const base = Math.ceil(stats.wealth / 2 + (stats.force + stats.cunning) / 4);
  return base + assets.reduce((sum, a) => sum + (a.income ?? 0), 0);
}

/** Assets above the attribute score in each category. Bases of Influence don't count. */
export function excessAssets(stats, assets) {
  return FACTION_STATS.flatMap(k => {
    const owned = assets.filter(a => a.category === k);
    return owned.length > stats[k] ? [{ stat: k, count: owned.length - stats[k] }] : [];
  });
}

/** Upkeep owed at the start of a turn: asset upkeep, then 1 Treasure per excess asset. */
export function factionUpkeep(stats, assets) {
  const upkeep = assets.reduce((sum, a) => sum + (a.upkeep ?? 0), 0);
  const excess = excessAssets(stats, assets).reduce((sum, e) => sum + e.count, 0);
  return { upkeep, excess, total: upkeep + excess };
}

/**
 * Pay upkeep from what a faction holds. Asset upkeep is paid first; excess
 * assets that can't be paid for are lost.
 */
export function payUpkeep(treasure, due) {
  const upkeepPaid = Math.min(treasure, due.upkeep);
  const left = treasure - upkeepPaid;
  const excessPaid = Math.min(left, due.excess);
  return { treasure: left - excessPaid, unpaidUpkeep: due.upkeep - upkeepPaid, lostExcess: due.excess - excessPaid };
}

/** The assets whose upkeep goes unpaid with this much Treasure. The dearest are paid first. */
export function unpaidAssets(treasure, assets) {
  let left = treasure;
  return assets.filter(a => a.upkeep > 0).sort((a, b) => b.upkeep - a.upkeep).filter(a => {
    if (a.upkeep > left) return true;
    left -= a.upkeep;
    return false;
  });
}

/**
 * Price and requirements for buying an asset. Reasons: rating, magic, treasure.
 * adjust is what other assets add to the price, or take off it.
 */
export function assetPurchase(asset, faction, { adjust = 0 } = {}) {
  const traits = new Set(faction.traits ?? []);
  const listed = traits.has("cheapAssets") && asset.cost <= 5 ? Math.max(1, asset.cost - 1) : asset.cost;
  const cost = Math.max(0, listed + adjust);
  const rating = faction[asset.category] ?? 0;
  const over = asset.rating > rating;
  const canOverreach = traits.has("overreach") && asset.rating <= rating + 2 && (faction.overreached ?? 0) < 2;
  let reason = null;
  if (over && !canOverreach) reason = "rating";
  else if (MAGIC_RATINGS.indexOf(asset.magic) > MAGIC_RATINGS.indexOf(faction.magic)) reason = "magic";
  else if (cost > faction.treasure) reason = "treasure";
  return { ok: !reason, reason, cost, overreach: over };
}

/** The d10s for one side of an attribute check: extra dice keep the highest, hampered dice the lowest. */
export function checkFormula(rating, { extra = 0, hampered = false } = {}) {
  if (hampered && extra > 0) return `1d10 + ${rating}`;
  if (hampered) return `2d10kl + ${rating}`;
  return extra > 0 ? `${1 + extra}d10kh + ${rating}` : `1d10 + ${rating}`;
}

/** Dice modifiers for one side, from its own traits and the other side's. */
export function checkDice(stat, own, other, { location = "", attacking = false, magic = "none" } = {}) {
  const traits = new Set(own.traits ?? []);
  const rival = new Set(other.traits ?? []);
  const at = place => !!location && samePlace(location, place);
  let extra = traits.has(`extra${stat[0].toUpperCase()}${stat.slice(1)}`) ? 1 : 0;
  if (traits.has("homeGround") && at(own.headquarters)) extra += 1;
  const strongMagic = MAGIC_RATINGS.indexOf(magic) >= MAGIC_RATINGS.indexOf("medium");
  const hampered = (rival.has("homeGround") && at(other.headquarters))
    || (attacking && strongMagic && rival.has("resistMagic"));
  return { extra, hampered };
}

/** A side with the crushing trait wins outright on more than double the rating, unless both have it. */
export function automaticWinner(attacker, defender) {
  const a = (attacker.traits ?? []).includes("crushing");
  const d = (defender.traits ?? []).includes("crushing");
  if (a === d) return null;
  if (a && attacker.rating > defender.rating * 2) return "attacker";
  if (d && defender.rating > attacker.rating * 2) return "defender";
  return null;
}

/** The attacker must roll higher; ties go to the defender. */
export function attackerWins(attackTotal, defenseTotal) {
  return attackTotal > defenseTotal;
}

/**
 * Damage to an asset. A Base of Influence passes what it actually lost on to
 * its faction, never the overflow.
 */
export function damageAsset(asset, damage, { baseSurvives = false } = {}) {
  const dealt = Math.min(asset.hp, Math.max(0, damage));
  let hp = asset.hp - dealt;
  const isBase = asset.category === "base";
  let survived = false;
  if (hp === 0 && isBase && baseSurvives) { hp = 1; survived = true; }
  return { hp, dealt, destroyed: hp === 0, survived, factionDamage: isBase ? dealt : 0 };
}

/** Average of a formula of dice and whole numbers, such as "1d4 - 1". */
function averageRoll(formula) {
  return [...String(formula).replace(/\s/g, "").matchAll(/([+-]?)(\d+)(?:d(\d+))?/g)]
    .reduce((sum, [, sign, n, sides]) => sum + (sign === "-" ? -1 : 1) * n * (sides ? (Number(sides) + 1) / 2 : 1), 0);
}

/** The counterattack suffered for a rerolled attack: the target's own, but never less than 1d6. */
export function rerollCounter(counter) {
  return averageRoll(counter) < 3.5 ? "1d6" : counter;
}

/** Repairing one asset: hit points healed per step, and what the nth repair this turn costs. */
export function repairStep(stats, asset, timesRepaired) {
  // A base has no attribute of its own, so the faction's best one is used.
  const rating = stats[asset.category] ?? Math.max(...FACTION_STATS.map(k => stats[k]));
  return { heals: Math.ceil(rating / 2), cost: timesRepaired + 1 };
}

/** Repairing the faction itself: half of its highest plus lowest attribute, rounded up. */
export function factionRepair(stats) {
  const v = FACTION_STATS.map(k => stats[k]);
  return Math.ceil((Math.max(...v) + Math.min(...v)) / 2);
}

/** What selling an asset returns: half its cost, or nothing when damaged. */
export function saleValue(asset) {
  return asset.hp < asset.maxHp ? 0 : Math.floor(asset.cost / 2);
}

/** Treasure looted from a destroyed enemy asset by a faction with the salvage trait. */
export function salvageValue(cost) {
  return Math.ceil(cost / 4);
}

export function samePlace(a, b) {
  const clean = s => String(s ?? "").trim().toLowerCase();
  return clean(a) === clean(b);
}

/** Places where a faction has an asset but no Base of Influence. */
export function expansionSites(assets) {
  const bases = assets.filter(a => a.category === "base");
  const sites = [];
  for (const a of assets) {
    if (a.category === "base" || !String(a.location ?? "").trim()) continue;
    if (bases.some(b => samePlace(b.location, a.location)) || sites.some(s => samePlace(s, a.location))) continue;
    sites.push(a.location);
  }
  return sites;
}

/** Progress a goal makes from an event such as { metric: "damage", amount: 4 }. */
export function goalProgress(goal, metric, amount = 1) {
  if (!goal?.name || goal.metric !== metric) return goal?.progress ?? 0;
  return Math.min(goal.target, goal.progress + amount);
}

/** The metric that destroying an asset counts toward. */
export function destroyMetric(category) {
  return `destroy${category[0].toUpperCase()}${category.slice(1)}`;
}

/** Highest initiative first; ties keep the order given. */
export function turnOrder(entries) {
  return [...entries].sort((a, b) => b.initiative - a.initiative);
}

/** Suggested attribute ranges and starting assets for a new faction. */
export const FACTION_SIZES = {
  small: { best: 4, second: 3, worst: 1, primaryAssets: 1, otherAssets: 1 },
  medium: { best: 6, second: 5, worst: 3, primaryAssets: 2, otherAssets: 2 },
  large: { best: 8, second: 7, worst: 4, primaryAssets: 4, otherAssets: 4 }
};
