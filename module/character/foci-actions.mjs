/**
 * Focus abilities the character uses from the sheet: Whirlwind Assault, Assassin's
 * concealed strike, Impervious Defense, a Gifted Chirurgeon's healing and Lucky's
 * trust to luck, plus the armor check for casters (Armored Magic).
 */
import { postNotice } from "../combat/check-card.mjs";
import { ruleWords } from "../rules/effects.mjs";
import { armoredCasting, focusKey, trustToLuck } from "../rules/foci.mjs";

const SYSTEM = "wwn-auto";
const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));

/** The focus actions this character has, for the Combat tab. */
export function focusActions(actor) {
  const foci = actor.system.foci ?? {};
  const rows = [];
  if (foci["whirlwind-assault"]) rows.push({ id: "whirlwind", img: "icons/svg/combat.svg", type: "WWN.Combat.type.onTurn", name: t("WWN.Focus.whirlwind"), desc: t("WWN.Focus.whirlwindText") });
  if (foci.assassin) rows.push({ id: "concealed", img: "icons/svg/mystery-man-black.svg", type: "WWN.Combat.type.main", name: t("WWN.Focus.concealed"), desc: t("WWN.Focus.concealedText") });
  if ((foci["impervious-defense"] ?? 0) >= 2) rows.push({ id: "impervious", img: "icons/svg/shield.svg", type: "WWN.Combat.type.instant", name: t("WWN.Focus.impervious"), desc: t("WWN.Focus.imperviousText") });
  if ((foci.lucky ?? 0) >= 2) rows.push({ id: "trustLuck", img: "icons/svg/d20-highlight.svg", type: "WWN.Combat.type.onTurn", name: t("WWN.Focus.trustLuck"), desc: t("WWN.Focus.trustLuckText") });
  return rows;
}

/** Run a focus action by id with the weapon picked on the Combat tab. */
export function runFocusAction(actor, id, weapon) {
  if (id === "whirlwind") return whirlwindAssault(actor, weapon);
  if (id === "concealed") return concealedStrike(actor, weapon);
  if (id === "impervious") return shrugOff(actor);
  if (id === "trustLuck") return trustLuck(actor);
  return null;
}

/** Hostile tokens next to the actor's token on the current scene. */
function adjacentFoes(actor) {
  const token = actor.getActiveTokens()[0];
  if (!token || !canvas?.ready) return [];
  const reach = (canvas.scene.grid.distance ?? 5) * 1.5;
  return canvas.tokens.placeables.filter(other => other !== token && other.actor
    && other.document.disposition !== token.document.disposition
    && canvas.grid.measurePath([token.center, other.center]).distance <= reach);
}

/** Whirlwind Assault 1: once per scene, On Turn, Shock to every foe in melee range. */
export async function whirlwindAssault(actor, weapon) {
  if (actor.getFlag(SYSTEM, "whirlwind")) return ui.notifications.warn(t("WWN.Focus.usedThisScene", { name: t("WWN.Focus.whirlwind") }));
  if (!weapon || weapon.system.skill === "shoot") return ui.notifications.warn(t("WWN.Focus.needMelee"));
  const targets = game.user.targets.size ? [...game.user.targets] : adjacentFoes(actor);
  if (!targets.length) return ui.notifications.warn(t("WWN.Focus.noFoes"));
  await actor.setFlag(SYSTEM, "whirlwind", true);
  return actor.rollAttack(weapon.id, { shockOnly: true, targetTokens: targets, note: t("WWN.Focus.whirlwindNote") });
}

/** Assassin 1: a point-blank thrown or melee attack in a surprise round with the hidden weapon can't miss. */
export async function concealedStrike(actor, weapon) {
  if (!weapon || weapon.system.skill === "shoot") return ui.notifications.warn(t("WWN.Focus.needMelee"));
  return actor.rollAttack(weapon.id, { autoHit: true, note: t("WWN.Focus.concealedNote") });
}

/** Lucky 2: once a session, roll 1d6: 2 or more helps, a 1 makes things worse. */
async function trustLuck(actor) {
  // A session is a day at the table.
  const today = new Date().toISOString().slice(0, 10);
  if (actor.getFlag(SYSTEM, "trustLuck") === today) return ui.notifications.warn(t("WWN.Focus.usedThisSession", { name: t("WWN.Focus.trustLuck") }));
  const roll = await new Roll("1d6").evaluate();
  await actor.setFlag(SYSTEM, "trustLuck", today);
  await roll.toMessage({ speaker: ChatMessage.getSpeaker({ actor }), flavor: t("WWN.Focus.trustLuck") });
  return postNotice({ actor, label: t("WWN.Focus.trustLuck"), lines: [t(`WWN.Focus.luck.${trustToLuck(roll.total)}`)] });
}

/** Nullifier (level 1): whether this creature or an ally within 20 feet has it. */
export function nullifierNear(actor) {
  if (actor.system.foci?.nullifier) return true;
  const token = actor.getActiveTokens?.()[0];
  if (!token || !globalThis.canvas?.ready) return false;
  return canvas.tokens.placeables.some(other => other !== token && other.actor?.system.foci?.nullifier
    && other.document.disposition === token.document.disposition
    && canvas.grid.measurePath([token.center, other.center]).distance <= 20);
}

/** Impervious Defense 2: once a day, shrug off one weapon attack or physical trauma. */
async function shrugOff(actor) {
  if (actor.getFlag(SYSTEM, "imperviousUsed")) return ui.notifications.warn(t("WWN.Focus.usedToday", { name: t("WWN.Focus.impervious") }));
  await actor.setFlag(SYSTEM, "imperviousUsed", true);
  return postNotice({ actor, label: t("WWN.Focus.impervious"), lines: [t("WWN.Focus.imperviousLine", { name: actor.name })] });
}

/** Armor and shields the character has readied. */
export const readiedArmor = actor => actor.items.filter(i => i.type === "armor" && i.system.location === "readied");

/** Heaviest worn armor and whether a shield is readied. */
export function wornArmor(actor) {
  const readied = readiedArmor(actor);
  const body = readied.filter(i => i.system.category !== "shield");
  return {
    encumbrance: body.reduce((m, i) => Math.max(m, Number(i.system.encumbrance) || 0), 0),
    worn: body.length > 0,
    shield: readied.some(i => i.system.category === "shield"),
    name: body[0]?.name ?? readied[0]?.name ?? ""
  };
}

/**
 * Mages can't cast or use arts in armor or with a shield unless Armored Magic allows it.
 * Asks before going ahead, since some traditions and GMs allow it. Writs are exempt,
 * and so are Healers' arts (p.80) and traditions an armoredArts rule names.
 * @returns {Promise<boolean>} whether to go ahead
 */
export async function armorAllowsMagic(actor, item) {
  if (actor.type !== "character" || item.system?.category) return true;
  const tradition = focusKey(item.system?.tradition);
  if (item.type === "art" && ["healer", ...ruleWords(actor.system.rules, "armoredArts").map(focusKey)].includes(tradition)) return true;
  const worn = wornArmor(actor);
  const why = armoredCasting(actor.system.foci ?? {}, worn);
  if (why === "ok") return true;
  return foundry.applications.api.DialogV2.confirm({
    window: { title: item.name },
    content: `<div class="wwn-auto wwn-dialog"><p>${t(`WWN.Focus.armored.${why}`, { name: actor.name, armor: worn.name })}</p></div>`,
    rejectClose: false
  });
}
