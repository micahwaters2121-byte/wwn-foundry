/**
 * What factions do to each other: attacks, repairs, purchases, expansion and
 * goals. Each function changes the documents and returns a line for the turn log.
 */
import { copyData, escapeHtml } from "../gm/content.mjs";
import { gmOnly } from "../secrecy.mjs";
import {
  FACTION_STATS, assetPurchase, attackerWins, automaticWinner, checkDice, checkFormula, damageAsset,
  destroyMetric, factionRepair, goalProgress, repairStep, rerollCounter, saleValue, salvageValue, samePlace
} from "../rules/factions.mjs";

const L = (key, data) => (data ? game.i18n.format(`WWN.Faction.${key}`, data) : game.i18n.localize(`WWN.Faction.${key}`));

export const assetsOf = faction => faction.items.filter(i => i.type === "asset");

/** The plain numbers the rules functions read. */
export function factionView(faction) {
  const s = faction.system;
  const overreached = assetsOf(faction).filter(a => a.system.category !== "base" && a.system.rating > s[a.system.category]).length;
  return {
    cunning: s.cunning, force: s.force, wealth: s.wealth, magic: s.magic, treasure: s.treasure,
    traits: s.traits ?? [], headquarters: s.headquarters, overreached
  };
}

const assetView = a => ({ category: a.system.category, hp: a.system.hp.value, maxHp: a.system.hp.max, cost: a.system.cost });

/** Post a card only the GMs can see. */
export async function postFactionCard(title, lines, rolls = []) {
  return ChatMessage.create({
    content: `<div class="wwn-auto wwn-card notice-card"><header class="card-header"><h3>${escapeHtml(title)}</h3></header>`
      + `<ul class="notice-lines">${lines.map(l => `<li>${escapeHtml(l)}</li>`).join("")}</ul></div>`,
    rolls,
    ...(rolls.length ? { sound: CONFIG.sounds.dice } : {}),
    ...gmOnly()
  });
}

/** Add to a faction's goal when the event is one it counts. */
export async function countGoal(faction, metric, amount = 1) {
  const goal = faction.system.goal;
  const progress = goalProgress(goal, metric, amount);
  if (progress !== goal.progress) await faction.update({ "system.goal.progress": progress });
}

/** Count a base that stands. Planting it against a rival's challenge makes the goal harder. */
export async function countBase(faction, { contested = false } = {}) {
  const { metric, difficulty, progress, target } = faction.system.goal;
  await countGoal(faction, "plantBase");
  if (contested && metric === "plantBase" && progress < target) await faction.update({ "system.goal.difficulty": difficulty + 1 });
}

/**
 * Apply damage to an asset, and to its faction when it is a Base of Influence.
 * The faction that did it gets goal progress and any salvage.
 */
async function harmAsset(asset, amount, source) {
  const owner = asset.parent;
  const result = damageAsset(assetView(asset), amount, {
    // A base saved once must be fully repaired before it can be saved again.
    baseSurvives: owner.system.traits.includes("baseSurvives") && !asset.getFlag("wwn-auto", "survived")
  });
  const lines = [L("log.damage", { asset: asset.name, amount: result.dealt })];
  if (result.survived) {
    lines.push(L("log.survived", { asset: asset.name }));
    await asset.setFlag("wwn-auto", "survived", true);
  }
  if (result.factionDamage) {
    const hp = Math.max(0, owner.system.hp.value - result.factionDamage);
    await owner.update({ "system.hp.value": hp });
    lines.push(L("log.factionDamage", { faction: owner.name, amount: result.factionDamage, hp }));
  }
  if (source) await countGoal(source, "damage", result.dealt);
  if (result.destroyed) {
    lines.push(L("log.destroyed", { asset: asset.name }));
    const { category, cost } = asset.system;
    await asset.delete();
    if (source) {
      await countGoal(source, destroyMetric(category));
      if (source.system.traits.includes("salvage") && cost > 0) {
        const gain = salvageValue(cost);
        await source.update({ "system.treasure": source.system.treasure + gain });
        lines.push(L("log.salvage", { faction: source.name, amount: gain }));
      }
    }
  } else {
    await asset.update({ "system.hp.value": result.hp });
  }
  if (result.factionDamage && owner.system.hp.value <= 0) {
    lines.push(L("log.collapse", { faction: owner.name }));
    if (source) await countGoal(source, "destroyFaction");
  }
  return lines;
}

const situationalDice = (dice, mod) => ({
  extra: dice.extra + (mod === "extra" ? 1 : 0),
  hampered: dice.hampered || mod === "hampered"
});

/** Roll both sides of an attribute check. */
async function opposed(faction, stat, rival, rivalStat, { location, magic, mods = {}, attacking = false } = {}) {
  const a = factionView(faction);
  const d = factionView(rival);
  const auto = automaticWinner({ rating: a[stat], traits: a.traits }, { rating: d[rivalStat], traits: d.traits });
  if (auto) return { won: auto === "attacker", rolls: [], text: L("log.automatic") };
  const own = situationalDice(checkDice(stat, a, d, { location, attacking, magic }), mods.attacker);
  const other = situationalDice(checkDice(rivalStat, d, a, { location }), mods.defender);
  const r1 = await new Roll(checkFormula(a[stat], own)).evaluate();
  const r2 = await new Roll(checkFormula(d[rivalStat], other)).evaluate();
  return { won: attackerWins(r1.total, r2.total), rolls: [r1, r2], text: L("log.totals", { attack: r1.total, defense: r2.total }) };
}

async function rollAmount(formula) {
  if (!formula || !Roll.validate(formula)) return null;
  return new Roll(formula).evaluate();
}

/**
 * One asset attacks another.
 * @param {Item} asset    the attacking asset
 * @param {Item} target   the asset the defender puts forward
 * @param {object} [opts]
 * @param {{attacker?:string, defender?:string}} [opts.mods]  "extra" or "hampered" dice from special abilities
 * @param {boolean} [opts.reroll]   roll again if the check fails, at the cost of a counterattack
 * @returns {Promise<{lines:string[], rerolled:boolean}>}
 */
export async function attackAsset(asset, target, { mods = {}, reroll = false } = {}) {
  const attacker = asset.parent;
  const defender = target.parent;
  const { stat, against, damage, special, noCounter } = asset.system.attack;
  const check = () => opposed(attacker, stat, defender, against, {
    location: asset.system.location || target.system.location, magic: asset.system.magic, mods, attacking: true
  });
  const lines = [L("log.attack", { asset: asset.name, target: target.name, faction: defender.name })];
  let result = await check();
  const rolls = [...result.rolls];
  lines.push(result.text);
  // Read before anything can delete the assets.
  const counterFormula = target.system.counter;
  const targetName = target.name;
  let rerolled = false;
  let countered = false;
  if (!result.won && reroll) {
    rerolled = true;
    countered = true;
    result = await check();
    rolls.push(...result.rolls);
    lines.push(L("log.reroll"), result.text);
  }
  if (asset.system.stealth) await asset.update({ "system.stealth": false });
  if (attacker.system.goal.metric === "peacefulTurns") await attacker.update({ "system.goal.progress": 0 });

  if (result.won) {
    lines.push(L("log.hit"));
    const roll = await rollAmount(damage);
    if (roll) {
      rolls.push(roll);
      lines.push(...await harmAsset(target, roll.total, attacker));
    }
    if (special || !roll) lines.push(L("log.special", { asset: asset.name }));
  } else {
    lines.push(L("log.miss"));
    countered = true;
  }
  if (countered && noCounter) lines.push(L("log.immune", { asset: asset.name }));
  else if (countered) {
    const roll = await rollAmount(rerolled ? rerollCounter(counterFormula) : counterFormula);
    if (roll) {
      rolls.push(roll);
      lines.push(L("log.counter", { target: targetName }), ...await harmAsset(asset, roll.total, defender));
    } else if (!result.won) lines.push(L("log.noCounter", { target: targetName }));
  }
  await postFactionCard(attacker.name, lines, rolls);
  return { lines, rerolled };
}

/** Repair one asset once. */
export async function repairAsset(asset, timesRepaired) {
  const faction = asset.parent;
  const { heals, cost } = repairStep(factionView(faction), asset.system, timesRepaired);
  if (faction.system.treasure < cost) return null;
  const before = asset.system.hp.value;
  const hp = Math.min(asset.system.hp.max, before + heals);
  await faction.update({ "system.treasure": faction.system.treasure - cost });
  await asset.update({ "system.hp.value": hp });
  if (hp === asset.system.hp.max && asset.getFlag("wwn-auto", "survived")) await asset.unsetFlag("wwn-auto", "survived");
  return L("log.repair", { asset: asset.name, amount: hp - before, cost });
}

/** Repair the faction's own hit points, for 1 Treasure. */
export async function repairFaction(faction) {
  if (faction.system.treasure < 1) return null;
  const before = faction.system.hp.value;
  const hp = Math.min(faction.system.hp.max, before + factionRepair(factionView(faction)));
  await faction.update({ "system.treasure": faction.system.treasure - 1, "system.hp.value": hp });
  return L("log.repair", { asset: faction.name, amount: hp - before, cost: 1 });
}

/**
 * Buy an asset from the catalogue and place it at one of the faction's bases.
 * @param {{adjust?:number, magic?:string}} [terms]  a changed price or Magic rating from other assets
 */
export async function buyAsset(faction, uuid, location, { adjust = 0, magic = "" } = {}) {
  const data = await copyData(uuid);
  if (!data) return null;
  const view = factionView(faction);
  const offer = assetPurchase(data.system, { ...view, magic: magic || view.magic }, { adjust });
  if (!offer.ok) return null;
  foundry.utils.mergeObject(data.system, {
    location,
    stealth: !!data.system.startsStealthed || faction.system.traits.includes("stealthPurchases"),
    hp: { value: data.system.hp.max }
  });
  await faction.update({ "system.treasure": faction.system.treasure - offer.cost });
  await faction.createEmbeddedDocuments("Item", [data]);
  return L("log.buy", { asset: data.name, location, cost: offer.cost });
}

export async function sellAsset(asset) {
  if (asset.system.unsellable) return null;
  const faction = asset.parent;
  const gain = saleValue(assetView(asset));
  const name = asset.name;
  await asset.delete();
  if (gain) await faction.update({ "system.treasure": faction.system.treasure + gain });
  return L("log.sell", { asset: name, amount: gain });
}

/** Troops left unpaid roll 1d6: gone on 1-3, out of the faction's hands on 4-6. */
export async function rollDesertion(asset) {
  const faction = asset.parent;
  const { name } = asset;
  const roll = await new Roll("1d6").evaluate();
  const lost = roll.total <= 3;
  if (lost) await asset.delete();
  else await asset.update({ "system.disabled": true });
  const line = L(lost ? "log.deserted" : "log.rogue", { asset: name, roll: roll.total });
  await postFactionCard(faction.name, [line], [roll]);
  return line;
}

/** Hide an asset for 2 Treasure. */
export async function hideAsset(asset) {
  const faction = asset.parent;
  if (faction.system.treasure < 2) return null;
  await faction.update({ "system.treasure": faction.system.treasure - 2 });
  await asset.update({ "system.stealth": true });
  return L("log.hide", { asset: asset.name });
}

/** True when another faction has a Base of Influence where the asset is. */
export function rivalBaseAt(faction, location, factions) {
  return factions.some(f => f.id !== faction.id
    && assetsOf(f).some(a => a.system.category === "base" && samePlace(a.system.location, location)));
}

export function baseData(location, hp, { primary = false } = {}) {
  return {
    name: L("baseAt", { location: location || L("headquarters") }), type: "asset", img: "icons/svg/castle.svg",
    system: { category: "base", rating: 0, cost: 0, hp: { value: hp, max: hp }, location, primary }
  };
}

/**
 * Plant a new base. Every rival with an asset there may win the right to
 * attack it at once.
 * @returns {Promise<{lines:string[], baseId:string, contests:string[]}|null>}
 */
export async function expandInfluence(faction, location, hp, rivals) {
  if (hp < 1 || faction.system.treasure < hp) return null;
  await faction.update({ "system.treasure": faction.system.treasure - hp });
  const [base] = await faction.createEmbeddedDocuments("Item", [baseData(location, hp)]);
  const lines = [L("log.expand", { location, hp })];
  const contests = [];
  const rolls = [];
  for (const rival of rivals) {
    if (rival.id === faction.id || !assetsOf(rival).some(a => samePlace(a.system.location, location))) continue;
    const result = await opposed(faction, "cunning", rival, "cunning", { location });
    rolls.push(...result.rolls);
    if (!result.won) contests.push(rival.id);
    lines.push(L(result.won ? "log.unopposed" : "log.contested", { faction: rival.name }));
  }
  if (!contests.length) await countBase(faction);
  await postFactionCard(faction.name, lines, rolls);
  return { lines, baseId: base.id, contests };
}

/** Evaluate a goal's difficulty or target formula with the faction's attributes. */
async function goalNumber(formula, faction, minimum) {
  const data = Object.fromEntries(FACTION_STATS.map(k => [k, faction.system[k]]));
  if (!Roll.validate(formula)) return minimum;
  const roll = await new Roll(formula, data).evaluate();
  return Math.max(minimum, Math.ceil(roll.total));
}

export async function adoptGoal(faction, uuid) {
  const goal = await fromUuid(uuid);
  if (!goal) return null;
  await faction.update({ "system.goal": {
    name: goal.name, description: goal.system.description, metric: goal.system.metric, progress: 0,
    difficulty: await goalNumber(goal.system.difficulty, faction, 0),
    target: await goalNumber(goal.system.target, faction, 1), freeDrop: !!goal.system.freeDrop
  } });
  return L("log.newGoal", { goal: goal.name });
}

const NO_GOAL = { name: "", description: "", metric: "manual", progress: 0, difficulty: 1, target: 1, freeDrop: false };

export async function completeGoal(faction) {
  const { name, difficulty } = faction.system.goal;
  await faction.update({ "system.xp": faction.system.xp + difficulty, "system.goal": NO_GOAL });
  return L("log.goalDone", { goal: name, xp: difficulty });
}

export async function abandonGoal(faction) {
  const { name, freeDrop } = faction.system.goal;
  await faction.update({ "system.goal": NO_GOAL, ...(freeDrop ? {} : { "system.paralysed": true }) });
  return L("log.goalDropped", { goal: name });
}
