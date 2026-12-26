/**
 * Optional rules for grittier or lower-magic games, each behind its own world
 * setting and off by default: slow healing, maiming wounds, more System Strain,
 * slow and pacifist magic, and how much magic the world has.
 */
import { postNotice } from "../combat/check-card.mjs";
import { isLeadGM } from "../lead-window.mjs";
import { saveSucceeds } from "../rules/checks.mjs";
import { ruleTotal } from "../rules/effects.mjs";
import {
  MAGIC_LEVELS, MORE_STRAIN_RECOVERY, PHYSICIAN_DIFFICULTY, castsSlowly, savesMade, slowHealingOutcome
} from "../rules/gritty.mjs";
import { findHealer, healLevel, rollHeal } from "./healing.mjs";
import { rollToolTable } from "./tables.mjs";

const SYSTEM = "wwn-auto";
const SWITCHES = ["slowHealing", "maimingWounds", "moreStrain", "slowMagic", "pacifistMagic"];
const on = key => game.settings.get(SYSTEM, key);
const L = (key, data) => (data ? game.i18n.format(`WWN.Gritty.${key}`, data) : game.i18n.localize(`WWN.Gritty.${key}`));

export const magicLevel = () => on("magicLevel");

/* ---------- System Strain ---------- */

/** Strain a night's rest removes from someone. */
export function restRecovery(actor, frail = actor.system.frail) {
  // Frail characters lose none (p.48).
  if (frail) return { recovery: 0 };
  return { recovery: (on("moreStrain") ? MORE_STRAIN_RECOVERY : 1) + ruleTotal(actor.system.rules, "restStrain") };
}

/** Nights of bed rest that end Frailty. With slow healing it may take a month, so the GM decides. */
export const bedRestNights = () => (on("slowHealing") ? Infinity : 7);

async function gainStrain(actor, amount = 1) {
  const { value, max } = actor.system.strain;
  if (value < max) await actor.update({ "system.strain.value": Math.min(max, value + amount) });
}

/** More System Strain: every saving throw a character makes costs one. */
export async function afterSave(actor) {
  if (actor.type === "character" && on("moreStrain")) await gainStrain(actor);
}

/** More System Strain: so does every fight, once it is over. */
async function afterCombat(combat) {
  if (!on("moreStrain") || !combat.round) return;
  const fighters = [...new Set(combat.combatants.map(c => c.actor))].filter(a => a?.type === "character");
  if (!fighters.length) return;
  for (const actor of fighters) await gainStrain(actor);
  await ChatMessage.create({
    content: `<div class="wwn-auto wwn-card notice-card"><header class="card-header"><h3>${L("strain.title")}</h3></header>
      <ul class="notice-lines"><li>${L("strain.combat", { names: fighters.map(a => foundry.utils.escapeHTML(a.name)).join(", ") })}</li></ul></div>`
  });
}

/** At their maximum, characters are exhausted until they rest below it. */
async function trackExhaustion(actor) {
  const { value, max } = actor.system.strain;
  const flagged = actor.getFlag(SYSTEM, "strained");
  const spent = max > 0 && value >= max;
  if (spent && !flagged) {
    await actor.setFlag(SYSTEM, "strained", true);
    await actor.toggleStatusEffect("exhausted", { active: true });
    await postNotice({ actor, label: L("strain.title"), lines: [L("strain.exhausted", { name: actor.name })] });
  } else if (!spent && flagged) {
    await actor.unsetFlag(SYSTEM, "strained");
    await actor.toggleStatusEffect("exhausted", { active: false });
  }
}

/* ---------- Lasting injuries ---------- */

function injuryItem(name, rules = [], description = "") {
  return { name, type: "feature", img: "icons/svg/bones.svg", system: { description, rules }, flags: { [SYSTEM]: { injury: true } } };
}

async function removeItem(actor, id) {
  if (id && actor.items.has(id)) await actor.deleteEmbeddedDocuments("Item", [id]);
}

/** Set aside what the last roll did to the patient and apply what this one does. Returns the lines to show. */
async function applyHealing(patient, card) {
  await removeItem(patient, card.itemId);
  card.itemId = null;
  const made = savesMade(card.rolls, card.target);
  const outcome = slowHealingOutcome(made);
  const lines = [L("heal.rolled", { rolls: card.rolls.join(", "), target: card.target, made })];
  if (outcome.dies) {
    card.hours ??= (await new Roll("1d12").evaluate()).total;
    lines.push(L("heal.dies", { name: patient.name, hours: card.hours }));
    return lines;
  }
  if (outcome.strain) {
    const [item] = await patient.createEmbeddedDocuments("Item", [injuryItem(
      L("heal.wound"), [{ key: "strainPermanent", value: outcome.strain, text: "", minLevel: 1 }], `<p>${L("heal.woundText", { n: outcome.strain })}</p>`
    )]);
    card.itemId = item?.id ?? null;
    lines.push(L("heal.strain", { n: outcome.strain }));
    if (patient.system.strain.permanent > patient.system.strain.max) lines.push(L(on("moreStrain") ? "heal.collapse" : "heal.tooMuch", { name: patient.name }));
  }
  lines.push(L(`heal.${outcome.frail}`));
  return lines;
}

async function postInjury(actor, label, card, lines, message = null) {
  const content = `<div class="wwn-auto wwn-card notice-card"><header class="card-header"><h3>${label}</h3></header>
    <ul class="notice-lines">${lines.map(l => `<li>${l}</li>`).join("")}</ul></div>`;
  const flags = { [SYSTEM]: { injuryCard: { ...card, label } } };
  if (message) return message.update({ content, flags });
  return ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), content, flags, sound: CONFIG.sounds.dice });
}

/** Slow Healing: once stabilized, three Physical saves decide how bad it is. */
export async function rollSlowHealing(patient) {
  if (!on("slowHealing")) return null;
  const rolls = [];
  for (let i = 0; i < 3; i++) rolls.push((await new Roll("1d20").evaluate()).total);
  const card = { kind: "healing", actorUuid: patient.uuid, rolls, target: patient.system.saves.physical, tended: false };
  return postInjury(patient, L("heal.title"), card, await applyHealing(patient, card));
}

/** Maiming Wounds: a failed Physical save when Mortally Wounded leaves a lasting injury. */
export async function rollMaiming(actor) {
  if (!on("maimingWounds")) return null;
  const save = await actor.rollSave("physical");
  if (save?.getFlag(SYSTEM, "check")?.success) return null;
  const drawn = await rollToolTable("maimingWound");
  const card = { kind: "maiming", actorUuid: actor.uuid, itemId: null, tended: false };
  if (!drawn?.text) return postInjury(actor, L("maim.title"), card, [L("maim.noTable", { name: actor.name })]);
  const repeat = actor.items.some(i => i.getFlag(SYSTEM, "injury") && i.name === drawn.text);
  const lines = [drawn.text];
  if (repeat) lines.push(L("maim.repeat"));
  else if (!drawn.flags.harmless) {
    const [item] = await actor.createEmbeddedDocuments("Item", [injuryItem(drawn.text, drawn.flags.rules ?? [])]);
    card.itemId = item?.id ?? null;
  } else card.tended = true;
  // Some results kill outright.
  if (drawn.flags.deadly) {
    await actor.toggleStatusEffect("mortallyWounded", { active: false });
    await actor.toggleStatusEffect("dead", { active: true, overlay: true });
    card.tended = true;
  }
  return postInjury(actor, L("maim.title"), card, lines);
}

/** A physician's button on an injury card. The check goes to chat and the GM's client carries it out. */
async function tend(message) {
  const card = message.getFlag(SYSTEM, "injuryCard");
  const patient = await fromUuid(card.actorUuid);
  const healer = patient && findHealer(patient);
  if (!healer) return null;
  return rollHeal(healer, {
    label: L("tend.label", { name: patient.name }), difficulty: PHYSICIAN_DIFFICULTY,
    data: { tends: message.id, healLevel: healLevel(healer) }
  });
}

async function recordTending(check) {
  const message = game.messages.get(check.tends);
  const card = foundry.utils.deepClone(message?.getFlag(SYSTEM, "injuryCard"));
  const patient = card && await fromUuid(card.actorUuid);
  if (!patient || card.tended) return;
  card.tended = true;
  if (!check.success) return message.setFlag(SYSTEM, "injuryCard", card);
  if (card.kind === "healing") {
    for (const [i, roll] of card.rolls.entries()) {
      if (roll < card.target) card.rolls[i] = (await new Roll("1d20").evaluate()).total;
    }
    return postInjury(patient, card.label, card, [L("heal.rerolled"), ...await applyHealing(patient, card)], message);
  }
  const target = patient.system.saves.physical;
  const roll = await new Roll("1d20 + @heal", { heal: Math.max(0, check.healLevel ?? 0) }).evaluate();
  const saved = saveSucceeds(roll.total, target, roll.dice[0]?.total);
  if (saved) {
    await removeItem(patient, card.itemId);
    card.itemId = null;
  }
  await message.setFlag(SYSTEM, "injuryCard", card);
  return postNotice({ actor: patient, label: card.label, lines: [L(saved ? "maim.saved" : "maim.stays", { name: patient.name, total: roll.total, target })] });
}

/** Permanent Strain arrives with an injury and leaves with it. */
async function injuryStrain(item, sign) {
  const actor = item.parent;
  if (actor?.type !== "character" || !isLeadGM()) return;
  const amount = (item.system.rules ?? []).filter(r => r.key === "strainPermanent").reduce((n, r) => n + r.value, 0);
  if (amount) await actor.update({ "system.strain.value": Math.max(0, actor.system.strain.value + sign * amount) });
}

/* ---------- Magic ---------- */

/** Pacifist Magic: characters' spells and arts do no hit point damage. Creatures' still can. */
export function harmless(actor) {
  return actor.type === "character" && on("pacifistMagic");
}

/** Slow Magic: whether this spell lands at the start of the caster's next turn. Only matters in a fight. */
export function landsLater(actor, spell) {
  return on("slowMagic") && spell.type === "spell" && castsSlowly(spell.system.description)
    && !!game.combat?.started && game.combat.combatants.some(c => c.actor === actor);
}

/** Mark the caster as casting until their next turn, tied to the spell's card. */
export async function beginCasting(actor, spell, message) {
  const old = actor.effects.filter(e => e.getFlag(SYSTEM, "casting")).map(e => e.id);
  if (old.length) await actor.deleteEmbeddedDocuments("ActiveEffect", old);
  return actor.createEmbeddedDocuments("ActiveEffect", [{
    name: L("slow.effect", { spell: spell.name }), img: "icons/svg/clockwork.svg", origin: actor.uuid,
    duration: { value: 1, units: "rounds" }, flags: { [SYSTEM]: { expires: "nextTurn", casting: message.id } }
  }]);
}

/** Any damage before the spell lands spoils it. */
async function spoilCasting(actor) {
  for (const effect of actor.effects.filter(e => e.getFlag(SYSTEM, "casting"))) {
    const message = game.messages.get(effect.getFlag(SYSTEM, "casting"));
    // Marked first, so removing the effect doesn't count as the spell landing.
    await message?.setFlag(SYSTEM, "spellSlow", "spoiled");
    await effect.delete();
    await postNotice({ actor, label: L("slow.title"), lines: [L("slow.spoiled", { name: actor.name })] });
  }
}

export function registerGrittyRules() {
  for (const key of SWITCHES) {
    game.settings.register(SYSTEM, key, {
      name: `WWN.Settings.${key}.name`, hint: `WWN.Settings.${key}.hint`,
      scope: "world", config: true, type: Boolean, default: false
    });
  }
  game.settings.register(SYSTEM, "magicLevel", {
    name: "WWN.Settings.magicLevel.name", hint: "WWN.Settings.magicLevel.hint",
    scope: "world", config: true, type: String, default: "normal",
    choices: Object.fromEntries(MAGIC_LEVELS.map(k => [k, `WWN.Settings.magicLevel.${k}`]))
  });

  Hooks.on("deleteCombat", async combat => {
    if (!isLeadGM()) return;
    // A spell still on its way lands when the fight is over.
    for (const actor of new Set(combat.combatants.map(c => c.actor))) {
      const casting = actor?.effects.filter(e => e.getFlag(SYSTEM, "casting")).map(e => e.id) ?? [];
      if (casting.length) await actor.deleteEmbeddedDocuments("ActiveEffect", casting);
    }
    await afterCombat(combat);
  });
  Hooks.on("createItem", item => injuryStrain(item, 1));
  Hooks.on("deleteItem", item => injuryStrain(item, -1));
  // Only the client making a change knows the old hit points, so it notes the loss for the others.
  Hooks.on("preUpdateActor", (actor, change, options) => {
    const hp = foundry.utils.getProperty(change, "system.hp.value");
    if (hp !== undefined && hp < actor.system.hp?.value) options.wwnHurt = true;
  });
  Hooks.on("updateActor", async (actor, change, options) => {
    if (!isLeadGM() || actor.type !== "character") return;
    if (options?.wwnHurt && on("slowMagic")) await spoilCasting(actor);
    if (on("moreStrain") && foundry.utils.getProperty(change, "system.strain.value") !== undefined) await trackExhaustion(actor);
  });
  Hooks.on("createChatMessage", message => {
    const check = message.getFlag(SYSTEM, "check");
    if (check?.tends && isLeadGM()) recordTending(check);
  });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const card = message.getFlag(SYSTEM, "injuryCard");
    if (!card || card.tended) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "cond-add";
    button.innerHTML = `<i class="fa-solid fa-kit-medical"></i> ${L("tend.button")}`;
    button.addEventListener("click", () => tend(message));
    html.querySelector(".wwn-card")?.append(button);
  });
}
