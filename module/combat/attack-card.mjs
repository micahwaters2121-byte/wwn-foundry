/**
 * Attack chat cards: roll once, resolve hit, miss and Shock per target, and
 * let the GM apply, halve, double or undo the damage from the card.
 */
import { resolveAttack, scaleDamage, TOTAL_DEFENSE } from "../rules/attack.mjs";
import { slayerHits } from "../rules/heroic.mjs";
import { ruleTotal } from "../rules/effects.mjs";
import { hideEnemyInfo } from "../secrecy.mjs";
import { isLeadGM } from "../lead-window.mjs";
import { queueCard } from "./card-queue.mjs";
import { postNotice } from "./check-card.mjs";
import { harm, undoHarm } from "./damage.mjs";

const SYSTEM = "wwn-auto";
const TEMPLATE = "systems/wwn-auto/templates/chat/attack-card.hbs";
/**
 * Roll an attack and post its chat card.
 * @param {object} opts
 * @param {Actor} opts.actor
 * @param {Item|null} [opts.item]
 * @param {string} opts.label
 * @param {number} opts.hitBonus
 * @param {string} opts.damageFormula
 * @param {{value:number, ac:number}|null} [opts.shock]
 * @param {number} [opts.shockBonus]
 * @param {boolean} [opts.melee]
 * @param {number} [opts.casterBonus]  extra damage and Shock against spellcasters
 * @param {number|null} [opts.autoHitHd] Slayer: targets with this many hit dice or fewer are always hit
 * @param {boolean} [opts.autoHit]      the attack can't miss (Assassin, Sniper's Eye)
 * @param {boolean} [opts.swarm]        a Swarm Attack: only Total Defense stops its Shock, not AC, shields or foci (p.44)
 * @param {boolean} [opts.shockOnly]    no attack roll: only Shock lands (Whirlwind Assault)
 * @param {string|null} [opts.missDamage] damage dealt even on a miss (Unarmed Combatant 2)
 * @param {"shove"|"grapple"|null} [opts.maneuver] what a hit leads to instead of damage; its card offers the opposed check
 * @param {Token[]|null} [opts.targetTokens] targets other than the user's targeted tokens
 */
export async function rollAttack({
  actor, item = null, label, hitBonus, damageFormula, shock = null, shockBonus = 0, melee = true,
  shockAnyAC = false, note = "", noDamage = false, damageCap = null, casterBonus = 0, autoHitHd = null,
  autoHit = false, swarm = false, shockOnly = false, missDamage = null, maneuver = null, targetTokens = null
}) {
  if (noDamage) casterBonus = 0;
  const hitRoll = await new Roll("1d20 + @hit", { hit: hitBonus }).evaluate();
  // Shatter a Shield does no damage; Swarm Attack can't push damage past the blow's usual maximum.
  const dmgRoll = await new Roll(noDamage || shockOnly ? "0" : damageFormula).evaluate();
  const missRoll = missDamage && !noDamage ? await new Roll(missDamage).evaluate() : null;
  const damageTotal = damageCap === null ? dmgRoll.total : Math.min(dmgRoll.total, damageCap);
  if (noDamage) shock = null;
  const natural = hitRoll.dice[0]?.total ?? null;
  if (shock && (shockAnyAC || swarm)) shock = { ...shock, ac: null };
  const round = combatRound();
  const shieldedThisRound = shieldsUsed(round);
  const targets = [...(targetTokens ?? game.user.targets)].map(token => {
    const ac = targetAC(token.actor);
    // Total Defense makes the target immune to Shock for the round. Close Combatant always does in melee.
    const immune = token.actor?.statuses?.has(TOTAL_DEFENSE) || (!swarm && !!token.actor?.system.foci?.["close-combatant"]);
    // Slayer (Heroic Warrior): always hits creatures with hit dice at or under the hero's level.
    const slayer = autoHitHd != null && token.actor?.type === "npc" && slayerHits(token.actor.system.hd, autoHitHd);
    const shockTaken = ruleTotal(token.actor?.system.rules, "shockTaken");
    const caster = !!casterBonus && isCaster(token.actor);
    const sure = slayer || autoHit;
    const result = resolveAttack({
      bonus: caster ? casterBonus : 0, shockTaken,
      hitTotal: shockOnly ? -Infinity : sure ? Infinity : hitRoll.total, targetAC: ac, damageTotal, shock: immune ? null : shock, shockBonus, melee,
      natural: sure || shockOnly ? null : natural
    });
    // A readied shield ignores the first Shock its bearer would take each round.
    let shielded = false;
    if (result.shock && !swarm && hasShield(token.actor) && !shieldedThisRound.has(token.document.uuid)) {
      shielded = true;
      shieldedThisRound.add(token.document.uuid);
      Object.assign(result, { damage: result.hit ? Math.max(0, damageTotal + (caster ? casterBonus : 0)) : 0, shock: false });
    }
    // Unarmed Combatant 2: a miss still does an unmodified 1d6, plus any Shock.
    if (!result.hit && missRoll) Object.assign(result, { damage: result.damage + missRoll.total, missHit: missRoll.total });
    return { tokenUuid: token.document.uuid, actorUuid: token.actor?.uuid, name: token.name, ac, ...result, slayer, caster, shockTaken, immune: !!immune, shielded, applied: null };
  });

  const data = {
    actorUuid: actor.uuid,
    itemId: item?.id ?? null,
    label,
    img: item?.img ?? actor.img ?? "",
    hit: shockOnly ? null : { total: hitRoll.total, formula: hitRoll.formula, natural, sure: autoHit },
    damage: { total: damageTotal, formula: damageCap !== null && damageTotal < dmgRoll.total ? `${dmgRoll.formula} (max ${damageCap})` : dmgRoll.formula },
    shock, shockBonus, melee, note, casterBonus, round, swarm, shockOnly, missDamage: missRoll?.total ?? null, maneuver,
    targets
  };

  const message = await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: await renderCard(data),
    rolls: [hitRoll, dmgRoll],
    sound: CONFIG.sounds.dice,
    flags: { [SYSTEM]: { attack: data } }
  });

  /** Fired for every attack; the animation bridge listens to this. */
  Hooks.callAll("wwn.attack", { message, actor, item, ...data });
  return message;
}

/** A target's AC. A creature's stat line AC is typed in, so effects such as Total Defense add to it here. */
function targetAC(actor) {
  const ac = actor?.system.ac ?? 10;
  return actor?.type === "npc" ? ac + (actor.system.bonuses?.ac ?? 0) : ac;
}

/** Whether a creature casts spells or uses a Mage class's arts. The GM can correct this on the card. */
function isCaster(actor) {
  return !!actor?.items.some(i => i.type === "spell" || (i.type === "class" && (i.system.archetype === "mage" || i.system.spellcaster))
    || (actor.type === "npc" && i.type === "art"));
}

/**
 * A target's result again, keeping or setting whether the blow hit. A readied
 * shield still stops the first Shock of the round: one this card already used
 * stays used, and otherwise it is free if no other card this round took it.
 */
function resolveAgain(data, target, hit, messageId = null) {
  const caster = target.caster ? data.casterBonus ?? 0 : 0;
  const result = resolveAttack({
    hitTotal: hit ? Infinity : -Infinity, targetAC: target.ac, damageTotal: data.damage.total,
    shock: target.immune ? null : data.shock, shockBonus: data.shockBonus, melee: data.melee,
    bonus: caster, shockTaken: target.shockTaken ?? 0
  });
  let shielded = false;
  if (result.shock && !data.swarm) {
    const actor = target.actorUuid ? fromUuidSync(target.actorUuid) : null;
    shielded = !!target.shielded || (hasShield(actor) && !shieldsUsed(data.round, messageId).has(target.tokenUuid));
    if (shielded) Object.assign(result, { damage: result.hit ? Math.max(0, data.damage.total + caster) : 0, shock: false });
  }
  // Unarmed Combatant 2: a miss does its 1d6, and a hit doesn't.
  const missHit = result.hit ? null : data.missDamage ?? null;
  if (missHit) result.damage += missHit;
  return { ...result, shielded, missHit };
}

/** Count a target as a spellcaster, or stop doing so, and work out its damage again. GM only. */
function toggleCaster(message, index) {
  return queueCard(message, () => switchCaster(message, index));
}

async function switchCaster(message, index) {
  if (!game.user.isGM) return;
  const data = foundry.utils.deepClone(message.getFlag(SYSTEM, "attack"));
  const target = data?.targets[index];
  if (!target || target.applied) return;
  target.caster = !target.caster;
  Object.assign(target, resolveAgain(data, target, target.hit, message.id));
  await message.update({ content: await renderCard(data), [`flags.${SYSTEM}.attack`]: data });
}

/** The opposed check of a shove or grapple has been made, so the card stops offering it. */
export function markContested(message, index) {
  const attack = message?.getFlag(SYSTEM, "attack");
  if (!attack?.targets[index]) return null;
  return queueCard(message, async () => {
    const data = foundry.utils.deepClone(message.getFlag(SYSTEM, "attack"));
    data.targets[index].contested = true;
    await message.update({ content: await renderCard(data), [`flags.${SYSTEM}.attack`]: data });
  });
}

/** This round of the running fight, as "combatId.round", or null outside combat. */
function combatRound() {
  const combat = game.combat;
  return combat?.started ? `${combat.id}.${combat.round}` : null;
}

/** Whether an actor has a shield readied (and isn't bashing with it). */
function hasShield(actor) {
  return !!actor?.items?.some(i => i.type === "armor" && i.system.category === "shield" && i.system.location === "readied");
}

/**
 * Tokens whose shield already stopped a Shock this round, read from this round's attack
 * cards, so any user's client can tell without writing to the target. Outside combat
 * every Shock counts as the first.
 */
function shieldsUsed(round, exceptMessageId = null) {
  const used = new Set();
  if (!round) return used;
  for (const message of game.messages.contents.slice(-100)) {
    if (message.id === exceptMessageId) continue;
    const data = message.getFlag(SYSTEM, "attack");
    if (data?.round !== round) continue;
    for (const t of data.targets ?? []) if (t.shielded) used.add(t.tokenUuid);
  }
  return used;
}

async function renderCard(data) {
  const attacker = data.actorUuid ? await fromUuid(data.actorUuid) : null;
  const rows = data.targets.map((t, index) => ({
    ...t,
    index,
    canContest: !!data.maneuver && t.hit && !t.contested,
    canCaster: !!data.casterBonus && !t.applied,
    // Veteran's Luck (full Warriors, once per scene): turn the Warrior's miss into a hit,
    // or an enemy's hit on the Warrior into a miss.
    canLuck: !t.luckBy && ((!t.hit && attacker?.system?.fullWarrior)
      || (t.hit && t.actorUuid && fromUuidSync(t.actorUuid)?.system?.fullWarrior)),
    outcome: t.hit ? "hit" : (t.shock ? "shock" : "miss"),
    outcomeLabel: game.i18n.localize(t.hit ? "WWN.Attack.hit" : (t.shock ? "WWN.Attack.shock" : "WWN.Attack.miss"))
  }));
  return foundry.applications.handlebars.renderTemplate(TEMPLATE, { ...data, rows, hasTargets: rows.length > 0 });
}

/**
 * Apply (or undo) damage for some targets on a card. GM only.
 * @param {ChatMessage} message
 * @param {Array<{index:number, multiplier?:number, undo?:boolean}>} changes
 */
export function applyAttackDamage(message, changes) {
  return queueCard(message, () => changeDamage(message, changes));
}

async function changeDamage(message, changes) {
  if (!game.user.isGM) return;
  const data = foundry.utils.deepClone(message.getFlag(SYSTEM, "attack"));
  if (!data) return;
  for (const { index, multiplier = 1, undo = false } of changes) {
    const target = data.targets[index];
    if (!target) continue;
    const actor = await fromUuid(target.actorUuid);
    if (!actor?.system.hp) continue;
    if (undo) {
      if (!target.applied) continue;
      await undoHarm(actor, target.applied);
      // After Undo the blow may be applied for real, without Lucky stopping it again.
      if (target.applied.lucky) Object.assign(target, { lucky: false, luckDeclined: true });
      target.applied = null;
    } else {
      if (target.applied) continue;
      const result = await harm(actor, scaleDamage(target.damage, multiplier), { luckDeclined: !!target.luckDeclined });
      target.applied = { ...result, multiplier };
      if (result.lucky) target.lucky = true;
      // Whirlwind Assault's own Shock isn't a normal attack.
      if (result.felled && !data.shockOnly) await whirlwindFollowUp(data.actorUuid);
    }
  }
  await message.update({ content: await renderCard(data), [`flags.${SYSTEM}.attack`]: data });
}

/**
 * Whirlwind Assault 2: the first kill in a round with a normal attack gives the
 * attacker a second attack. Posts the reminder once per round.
 */
async function whirlwindFollowUp(attackerUuid) {
  const attacker = attackerUuid ? await fromUuid(attackerUuid) : null;
  if ((attacker?.system?.foci?.["whirlwind-assault"] ?? 0) < 2) return;
  const round = game.combat?.started ? `${game.combat.id}.${game.combat.round}` : null;
  if (round && attacker.getFlag(SYSTEM, "whirlwindRound") === round) return;
  if (round) await attacker.setFlag(SYSTEM, "whirlwindRound", round);
  await postNotice({ actor: attacker, label: game.i18n.localize("WWN.Focus.whirlwind"), lines: [game.i18n.format("WWN.Attack.whirlwind", { name: attacker.name })] });
}

/**
 * Veteran's Luck on one target row: the attacking Warrior's miss becomes a hit,
 * or an enemy's hit on a Warrior becomes a miss. Once per scene per Warrior. GM only.
 */
export function veteransLuck(message, index) {
  return queueCard(message, () => useLuck(message, index));
}

async function useLuck(message, index) {
  if (!game.user.isGM) return;
  const data = foundry.utils.deepClone(message.getFlag(SYSTEM, "attack"));
  const target = data?.targets[index];
  if (!target || target.luckBy) return;
  const warrior = target.hit ? await fromUuid(target.actorUuid) : await fromUuid(data.actorUuid);
  if (!warrior?.system?.fullWarrior) return;
  if (warrior.getFlag(SYSTEM, "veteransLuck")) {
    return ui.notifications.warn(game.i18n.format("WWN.Attack.luckUsed", { name: warrior.name }));
  }
  const result = resolveAgain(data, target, !target.hit, message.id);
  await warrior.setFlag(SYSTEM, "veteransLuck", true);
  // Damage already applied (by hand or automatically) is given back before the result changes,
  // and the new result's damage is applied the same way the old one was.
  const reapply = target.applied ? target.applied.multiplier ?? 1 : null;
  if (target.applied) {
    const actor = await fromUuid(target.actorUuid);
    if (actor?.system.hp) await undoHarm(actor, target.applied);
    target.lucky = false;
    target.applied = null;
  }
  Object.assign(target, result, { luckBy: warrior.name });
  if (target.damage > 0 && (reapply !== null || game.settings.get(SYSTEM, "autoApplyDamage"))) {
    await message.update({ [`flags.${SYSTEM}.attack`]: data });
    return changeDamage(message, [{ index, multiplier: reapply ?? 1 }]);
  }
  await message.update({ content: await renderCard(data), [`flags.${SYSTEM}.attack`]: data });
}

/** Wire up card buttons, auto-apply, and the setting. */
export function registerAttackCards() {
  game.settings.register(SYSTEM, "autoApplyDamage", {
    name: "WWN.Settings.autoApply.name",
    hint: "WWN.Settings.autoApply.hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: false
  });

  Hooks.on("renderChatMessageHTML", (message, html) => {
    if (!message.getFlag(SYSTEM, "attack")) return;
    if (!game.user.isGM) {
      html.querySelectorAll(".gm-only").forEach(el => el.remove());
      if (hideEnemyInfo()) html.querySelectorAll(".target-ac").forEach(el => el.remove());
      return;
    }
    html.querySelectorAll("[data-wwn-action]").forEach(button => {
      button.addEventListener("click", event => {
        event.preventDefault();
        const { wwnAction, index } = button.dataset;
        const i = Number(index);
        const change = {
          apply: { index: i, multiplier: 1 },
          half: { index: i, multiplier: 0.5 },
          double: { index: i, multiplier: 2 },
          undo: { index: i, undo: true }
        }[wwnAction];
        if (wwnAction === "luck") veteransLuck(message, i);
        else if (wwnAction === "caster") toggleCaster(message, i);
        else if (change) applyAttackDamage(message, [change]);
      });
    });
  });

  Hooks.on("createChatMessage", message => {
    const data = message.getFlag(SYSTEM, "attack");
    if (!data || !game.settings.get(SYSTEM, "autoApplyDamage")) return;
    if (!isLeadGM()) return;
    const changes = data.targets.map((t, index) => ({ index, damage: t.damage })).filter(c => c.damage > 0);
    if (changes.length) applyAttackDamage(message, changes);
  });
}
