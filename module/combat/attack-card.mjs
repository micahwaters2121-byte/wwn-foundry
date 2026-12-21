/**
 * Attack chat cards: roll once, resolve hit, miss and Shock per target, and
 * let the GM apply, halve, double or undo the damage from the card.
 */
import { applyHp, resolveAttack, scaleDamage } from "../rules/attack.mjs";
import { hideEnemyInfo } from "../secrecy.mjs";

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
 */
export async function rollAttack({
  actor, item = null, label, hitBonus, damageFormula, shock = null, shockBonus = 0, melee = true,
  shockAnyAC = false, note = "", noDamage = false, damageCap = null
}) {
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
    const result = resolveAttack({
      hitTotal: hitRoll.total, targetAC: ac, damageTotal, shock: immune ? null : shock, shockBonus, melee, natural
    });
    return { tokenUuid: token.document.uuid, actorUuid: token.actor?.uuid, name: token.name, ac, ...result, applied: null };
  });

  const data = {
    actorUuid: actor.uuid,
    itemId: item?.id ?? null,
    label,
    hit: { total: hitRoll.total, formula: hitRoll.formula, natural },
    damage: { total: damageTotal, formula: damageCap !== null && damageTotal < dmgRoll.total ? `${dmgRoll.formula} (max ${damageCap})` : dmgRoll.formula },
    shock, shockBonus, melee, note,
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

async function renderCard(data) {
  const rows = data.targets.map((t, index) => ({
    ...t,
    index,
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
        if (change) applyAttackDamage(message, [change]);
      });
    });
  });

  Hooks.on("createChatMessage", message => {
    const data = message.getFlag(SYSTEM, "attack");
    if (!data || !game.settings.get(SYSTEM, "autoApplyDamage")) return;
    if (!game.users.activeGM?.isSelf) return;
    const changes = data.targets.map((t, index) => ({ index, damage: t.damage })).filter(c => c.damage > 0);
    if (changes.length) applyAttackDamage(message, changes);
  });
}
