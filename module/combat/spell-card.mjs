/**
 * Spell chat cards, used by spells and by arts with a formula or a save: the
 * text, damage or healing rolled once, and per target a save button and GM
 * buttons to apply it (half on a save where the text says so) and its own
 * Active Effects.
 */
import { postNotice } from "./check-card.mjs";
import { killingBlow } from "../rules/foci.mjs";
import { hasRule } from "../rules/effects.mjs";
import { beginCasting, harmless, landsLater } from "../character/gritty.mjs";
import { isLeadGM } from "../lead-window.mjs";
import { queueCard } from "./card-queue.mjs";
import { harm, heal, undoHarm, undoHeal } from "./damage.mjs";

const SYSTEM = "wwn-auto";
const TEMPLATE = "systems/wwn-auto/templates/chat/spell-card.hbs";

/** Damage a target takes from a spell, given its save result. Some targets halve it before anything else. */
export function spellDamageFor(total, { saved = false, halfOnSave = false, negateOnSave = false, halved = false } = {}) {
  if (!total) return 0;
  if (halved) total = Math.floor(total / 2);
  if (saved && negateOnSave) return 0;
  if (saved && halfOnSave) return Math.floor(total / 2);
  return total;
}

/**
 * Post a spell's card. Called after the cast has been paid for.
 * @param {Actor} actor
 * @param {Item} spell
 * @param {string[]} lines   notes such as casts left
 * @param {object} [opts]
 * @param {boolean} [opts.noBonus]    damage nothing adds to or halves (Heroic Fray)
 * @param {object} [opts.rollData]    extra values for the formula
 * @param {Array<{tokenUuid:string|null, name:string, actor:Actor}>} [opts.targets]  instead of the user's targets
 * @param {{strain:number, minutes:number, difficulty:number}} [opts.poison]  the damage is poison: System Strain on a failed save, and a slower death
 * @param {string} [opts.hook]        hook fired once the card is up
 * @param {object} [opts.hookData]
 */
export async function postSpellCard(actor, spell, lines = [], { noBonus = false, rollData: extra = {}, targets = null, poison = null, hook = "wwn.spell", hookData = {} } = {}) {
  const s = spell.system;
  const rollData = { ...actor.getRollData(), ...extra };
  const healing = !!s.healing;
  // Killing Blow adds half the Warrior's level, rounded up, to spell damage too.
  // In a world of pacifist magic, characters' spells and arts do no damage.
  const damage = harmless(actor) && spell.type && !healing ? "" : s.damage;
  if (s.damage && !damage) lines = [...lines, game.i18n.localize("WWN.Gritty.pacifist")];
  const slow = landsLater(actor, spell);
  if (slow) lines = [...lines, game.i18n.format("WWN.Gritty.slow.line", { name: actor.name })];
  const killing = damage && !healing && !noBonus && actor.system?.fullWarrior ? killingBlow(actor.system.level, true) : 0;
  const base = damage ? Roll.replaceFormulaData(damage, rollData, { missing: "0" }) : "";
  const formula = base && killing ? `${base} + ${killing}` : base;
  const damageRoll = formula && Roll.validate(formula) ? await new Roll(formula).evaluate() : null;
  const description = await foundry.applications.ux.TextEditor.implementation.enrichHTML(s.description ?? "", {
    relativeTo: spell, rollData
  });
  // Healing with nobody targeted is for the one using it.
  const chosen = targets ?? [...game.user.targets].map(token => ({ tokenUuid: token.document.uuid, name: token.name, actor: token.actor }));
  if (healing && !chosen.length) chosen.push({ tokenUuid: null, name: actor.name, actor });
  const data = {
    actorUuid: actor.uuid,
    itemUuid: spell.uuid,
    label: spell.name,
    img: spell.img,
    lines,
    description,
    damage: damageRoll ? { total: damageRoll.total, formula: damageRoll.formula } : null,
    save: s.save || null,
    onSave: s.onSave || "none",
    healing,
    strain: Number(s.strain) || 0,
    magical: !s.mundane,
    poison,
    hasEffects: spell.effects?.size > 0,
    targets: chosen.map(({ tokenUuid, name, actor: target }) => ({
      tokenUuid, actorUuid: target?.uuid, name,
      halved: !healing && !noBonus && spell.type !== "art" && hasRule(target?.system.rules, "halfSpellDamage"), saved: null, saveTotal: null, applied: null, effectsApplied: false
    }))
  };
  const message = await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: await renderCard(data),
    rolls: damageRoll ? [damageRoll] : [],
    sound: damageRoll ? CONFIG.sounds.dice : undefined,
    flags: { [SYSTEM]: { spell: data, ...(slow ? { spellSlow: "waiting" } : {}) } }
  });
  if (slow) await beginCasting(actor, spell, message);
  // The card's targets are plain rows; listeners get the tokens.
  Hooks.callAll(hook, { ...data, message, actor, item: spell, ...hookData, targets: [...game.user.targets] });
  return message;
}

async function renderCard(data) {
  const rows = data.targets.map((t, index) => ({
    ...t, index,
    damage: spellDamageFor(data.damage?.total, {
      saved: t.saved, halfOnSave: data.onSave === "half", negateOnSave: data.onSave === "negate", halved: t.halved
    }),
    saveLabel: t.saved === null ? "" : game.i18n.localize(t.saved ? "WWN.Spell.saved" : "WWN.Spell.failed")
  }));
  return foundry.applications.handlebars.renderTemplate(TEMPLATE, {
    ...data, rows, hasTargets: rows.length > 0,
    saveName: data.save ? game.i18n.localize(CONFIG.WWN.saves[data.save] ?? "WWN.Save.label") : "",
    onSaveLabel: data.onSave !== "none" ? game.i18n.localize(`WWN.Spell.onSave.${data.onSave}`) : ""
  });
}

/** Change a card's data, one change at a time. */
function updateCard(message, mutate) {
  return queueCard(message, async () => {
    const data = foundry.utils.deepClone(message.getFlag(SYSTEM, "spell"));
    if (!data) return;
    await mutate(data);
    await message.update({ content: await renderCard(data), [`flags.${SYSTEM}.spell`]: data });
  });
}

/** A target's save belongs to the GM and whoever plays them. */
function canSave(target) {
  return game.user.isGM || !!(target?.actorUuid && fromUuidSync(target.actorUuid)?.isOwner);
}

async function rollTargetSave(message, index) {
  const data = message.getFlag(SYSTEM, "spell");
  const target = data?.targets[index];
  const actor = target && await fromUuid(target.actorUuid);
  if (!actor || !data.save || target.saved !== null || !canSave(target)) return;
  // The save card names the spell card it answers; the GM's client records it there,
  // so a player's own save still updates the card.
  await actor.rollSave(data.save, { spellMessage: message.id, spellTarget: index, mundane: data.magical === false });
}

/** Record a save on its spell card. Runs on the active GM's client. */
async function recordSave(check) {
  const message = game.messages.get(check.spellMessage);
  const data = message?.getFlag(SYSTEM, "spell");
  const index = Number(check.spellTarget);
  if (!data?.targets[index] || data.targets[index].saved !== null) return;
  await updateCard(message, d => {
    if (d.targets[index].saved !== null) return;
    d.targets[index].saved = !!check.success;
    d.targets[index].saveTotal = check.total;
  });
  // With automatic damage on, a target's damage lands once its save is known.
  if (autoApply() && data.damage?.total && !message.getFlag(SYSTEM, "spellSlow")) await applyDamage(message, index);
}

function autoApply() {
  return game.settings.get(SYSTEM, "autoApplyDamage");
}

export async function applyDamage(message, index, undo = false) {
  if (!game.user.isGM) return;
  await updateCard(message, async d => {
    const target = d.targets[index];
    const actor = target && await fromUuid(target.actorUuid);
    if (!actor?.system.hp) return;
    if (undo) {
      if (!target.applied) return;
      await (d.healing ? undoHeal : undoHarm)(actor, target.applied);
      // After Undo the damage may be applied for real, without Lucky stopping it again.
      if (target.applied.poisonStrain) await addStrain(actor, -target.applied.poisonStrain);
      if (target.applied.lucky) target.luckDeclined = true;
      target.applied = null;
      return;
    }
    if (target.applied) return;
    const amount = spellDamageFor(d.damage?.total, {
      saved: target.saved, halfOnSave: d.onSave === "half", negateOnSave: d.onSave === "negate", halved: target.halved
    });
    target.applied = d.healing
      ? await heal(actor, amount, { strain: d.strain, magical: d.magical !== false })
      : await harm(actor, amount, { luckDeclined: !!target.luckDeclined, poison: d.poison });
    if (d.poison?.strain && !target.saved && !target.applied.lucky && actor.system.strain) {
      target.applied.poisonStrain = d.poison.strain;
      await addStrain(actor, d.poison.strain);
    }
  });
}

/** Poison can push System Strain past its maximum, and then its victim collapses (p.49). */
async function addStrain(actor, amount) {
  const { value, max } = actor.system.strain;
  await actor.update({ "system.strain.value": Math.max(0, value + amount) });
  if (amount > 0 && value + amount > max) {
    await postNotice({
      actor, label: game.i18n.localize("WWN.Hazard.poison"),
      lines: [foundry.utils.escapeHTML(game.i18n.format("WWN.Hazard.overStrained", { name: actor.name }))]
    });
  }
}

async function applyEffects(message, index) {
  if (!game.user.isGM) return;
  await updateCard(message, async d => {
    const target = d.targets[index];
    const actor = target && await fromUuid(target.actorUuid);
    const spell = await fromUuid(d.itemUuid);
    if (!actor || !spell || target.effectsApplied) return;
    const effects = spell.effects.map(e => ({ ...e.toObject(), _id: undefined, origin: spell.uuid, transfer: false, disabled: false }));
    if (effects.length) await actor.createEmbeddedDocuments("ActiveEffect", effects);
    target.effectsApplied = true;
  });
}

/** Slow Magic: the caster's next turn has come unharmed, so the spell lands. */
async function landSpell(message) {
  await message.unsetFlag(SYSTEM, "spellSlow");
  const data = message.getFlag(SYSTEM, "spell");
  const caster = await fromUuid(data.actorUuid);
  await postNotice({ actor: caster, label: data.label, lines: [game.i18n.localize("WWN.Gritty.slow.lands")] });
  if (!autoApply() || !data.damage?.total) return;
  for (const [i, t] of data.targets.entries()) if (!data.save || t.saved !== null) await applyDamage(message, i);
}

export function registerSpellCards() {
  Hooks.on("deleteActiveEffect", effect => {
    const message = game.messages?.get(effect.getFlag(SYSTEM, "casting"));
    if (isLeadGM() && message?.getFlag(SYSTEM, "spellSlow") === "waiting") landSpell(message);
  });
  Hooks.on("createChatMessage", message => {
    const check = message.getFlag(SYSTEM, "check");
    if (!check?.spellMessage || !isLeadGM()) return;
    recordSave(check);
  });
  // Spells without a save apply their damage at once when automatic damage is on.
  Hooks.on("createChatMessage", async message => {
    const data = message.getFlag(SYSTEM, "spell");
    if (!data?.damage?.total || data.save || message.getFlag(SYSTEM, "spellSlow") || !autoApply() || !isLeadGM()) return;
    for (let i = 0; i < data.targets.length; i++) await applyDamage(message, i);
  });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    if (!message.getFlag(SYSTEM, "spell")) return;
    if (!game.user.isGM) html.querySelectorAll(".gm-only").forEach(el => el.remove());
    // Nothing to apply until a slow spell lands, or ever if it was spoiled.
    if (message.getFlag(SYSTEM, "spellSlow")) html.querySelectorAll(".target-buttons").forEach(el => el.remove());
    const targets = message.getFlag(SYSTEM, "spell").targets;
    html.querySelectorAll("[data-wwn-spell]").forEach(button => {
      if (button.dataset.wwnSpell === "save" && !canSave(targets[Number(button.dataset.index)])) return button.remove();
      button.addEventListener("click", event => {
        event.preventDefault();
        const index = Number(button.dataset.index);
        const run = {
          save: () => rollTargetSave(message, index),
          apply: () => applyDamage(message, index),
          undo: () => applyDamage(message, index, true),
          effects: () => applyEffects(message, index)
        }[button.dataset.wwnSpell];
        run?.();
      });
    });
  });
}
