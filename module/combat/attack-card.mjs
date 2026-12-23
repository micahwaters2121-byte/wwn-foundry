/**
 * Attack chat cards: roll once, resolve hit, miss and Shock per target, and
 * let the GM apply, halve, double or undo the damage from the card.
 */
import { applyHp, resolveAttack, scaleDamage } from "../rules/attack.mjs";
import { slayerHits } from "../rules/heroic.mjs";
import { ruleTotal } from "../rules/effects.mjs";
import { hideEnemyInfo } from "../secrecy.mjs";
import { isLeadGM } from "../lead-window.mjs";

const SYSTEM = "wwn-auto";
const TEMPLATE = "systems/wwn-auto/templates/chat/attack-card.hbs";
/** Status set by the Total Defense combat action. */
export const TOTAL_DEFENSE = "wwn-total-defense";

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
 */
export async function rollAttack({
  actor, item = null, label, hitBonus, damageFormula, shock = null, shockBonus = 0, melee = true,
  shockAnyAC = false, note = "", noDamage = false, damageCap = null, casterBonus = 0, autoHitHd = null
}) {
  if (noDamage) casterBonus = 0;
  const hitRoll = await new Roll("1d20 + @hit", { hit: hitBonus }).evaluate();
  // Shatter a Shield does no damage; Swarm Attack can't push damage past the blow's usual maximum.
  const dmgRoll = await new Roll(noDamage ? "0" : damageFormula).evaluate();
  const damageTotal = damageCap === null ? dmgRoll.total : Math.min(dmgRoll.total, damageCap);
  if (noDamage) shock = null;
  const natural = hitRoll.dice[0]?.total ?? null;
  if (shock && shockAnyAC) shock = { ...shock, ac: null };
  const targets = [...game.user.targets].map(token => {
    const ac = token.actor?.system.ac ?? 10;
    // Total Defense makes the target immune to Shock for the round.
    const immune = token.actor?.statuses?.has(TOTAL_DEFENSE);
    // Slayer (Heroic Warrior): always hits creatures with hit dice at or under the hero's level.
    const slayer = autoHitHd != null && token.actor?.type === "npc" && slayerHits(token.actor.system.hd, autoHitHd);
    const shockTaken = ruleTotal(token.actor?.system.rules, "shockTaken");
    const caster = !!casterBonus && isCaster(token.actor);
    const result = resolveAttack({
      bonus: caster ? casterBonus : 0, shockTaken,
      hitTotal: slayer ? Infinity : hitRoll.total, targetAC: ac, damageTotal, shock: immune ? null : shock, shockBonus, melee,
      natural: slayer ? null : natural
    });
    return { tokenUuid: token.document.uuid, actorUuid: token.actor?.uuid, name: token.name, ac, ...result, slayer, caster, shockTaken, immune: !!immune, applied: null };
  });

  const data = {
    actorUuid: actor.uuid,
    itemId: item?.id ?? null,
    label,
    img: item?.img ?? actor.img ?? "",
    hit: { total: hitRoll.total, formula: hitRoll.formula, natural },
    damage: { total: damageTotal, formula: damageCap !== null && damageTotal < dmgRoll.total ? `${dmgRoll.formula} (max ${damageCap})` : dmgRoll.formula },
    shock, shockBonus, melee, note, casterBonus,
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

/** Whether a creature casts spells or uses a Mage class's arts. The GM can correct this on the card. */
function isCaster(actor) {
  return !!actor?.items.some(i => i.type === "spell" || (i.type === "class" && (i.system.archetype === "mage" || i.system.spellcaster))
    || (actor.type === "npc" && i.type === "art"));
}

/** A target's result again, keeping or setting whether the blow hit. */
function resolveAgain(data, target, hit) {
  return resolveAttack({
    hitTotal: hit ? Infinity : -Infinity, targetAC: target.ac, damageTotal: data.damage.total,
    shock: target.immune ? null : data.shock, shockBonus: data.shockBonus, melee: data.melee,
    bonus: target.caster ? data.casterBonus ?? 0 : 0, shockTaken: target.shockTaken ?? 0
  });
}

/** Count a target as a spellcaster, or stop doing so, and work out its damage again. GM only. */
async function toggleCaster(message, index) {
  if (!game.user.isGM) return;
  const data = foundry.utils.deepClone(message.getFlag(SYSTEM, "attack"));
  const target = data?.targets[index];
  if (!target || target.applied) return;
  target.caster = !target.caster;
  Object.assign(target, resolveAgain(data, target, target.hit));
  await message.update({ content: await renderCard(data), [`flags.${SYSTEM}.attack`]: data });
}

async function renderCard(data) {
  const attacker = data.actorUuid ? await fromUuid(data.actorUuid) : null;
  const rows = data.targets.map((t, index) => ({
    ...t,
    index,
    canCaster: !!data.casterBonus && !t.applied,
    // Veteran's Luck (full Warriors, once per scene): turn the Warrior's miss into a hit,
    // or an enemy's hit on the Warrior into a miss.
    canLuck: !t.luckBy && ((!t.hit && attacker?.system?.fullWarrior)
      || (t.hit && t.actorUuid && foundry.utils.fromUuidSync(t.actorUuid)?.system?.fullWarrior)),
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
export async function applyAttackDamage(message, changes) {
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
      // Undo restores what was actually lost, so damage past 0 HP isn't healed back.
      const lost = target.applied.lost ?? target.applied.amount;
      await actor.update({ "system.hp.value": applyHp(actor.system.hp, -lost) });
      target.applied = null;
    } else {
      if (target.applied) continue;
      const amount = scaleDamage(target.damage, multiplier);
      const before = actor.system.hp.value;
      const after = applyHp(actor.system.hp, amount);
      await actor.update({ "system.hp.value": after });
      target.applied = { amount, multiplier, lost: before - after };
    }
  }
  await message.update({ content: await renderCard(data), [`flags.${SYSTEM}.attack`]: data });
}

/**
 * Veteran's Luck on one target row: the attacking Warrior's miss becomes a hit,
 * or an enemy's hit on a Warrior becomes a miss. Once per scene per Warrior. GM only.
 */
export async function veteransLuck(message, index) {
  if (!game.user.isGM) return;
  const data = foundry.utils.deepClone(message.getFlag(SYSTEM, "attack"));
  const target = data?.targets[index];
  if (!target || target.luckBy) return;
  const warrior = target.hit ? await fromUuid(target.actorUuid) : await fromUuid(data.actorUuid);
  if (!warrior?.system?.fullWarrior) return;
  if (warrior.getFlag(SYSTEM, "veteransLuck")) {
    return ui.notifications.warn(game.i18n.format("WWN.Attack.luckUsed", { name: warrior.name }));
  }
  const result = resolveAgain(data, target, !target.hit);
  await warrior.setFlag(SYSTEM, "veteransLuck", true);
  // Damage already applied (by hand or automatically) is given back before the result changes,
  // and the new result's damage is applied the same way the old one was.
  const reapply = target.applied ? target.applied.multiplier ?? 1 : null;
  if (target.applied) {
    const actor = await fromUuid(target.actorUuid);
    const lost = target.applied.lost ?? target.applied.amount;
    if (actor?.system.hp) await actor.update({ "system.hp.value": applyHp(actor.system.hp, -lost) });
    target.applied = null;
  }
  Object.assign(target, result, { luckBy: warrior.name });
  if (target.damage > 0 && (reapply !== null || game.settings.get(SYSTEM, "autoApplyDamage"))) {
    await message.update({ [`flags.${SYSTEM}.attack`]: data });
    return applyAttackDamage(message, [{ index, multiplier: reapply ?? 1 }]);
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
