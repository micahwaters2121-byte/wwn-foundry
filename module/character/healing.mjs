/**
 * What one character does for another's wounds: who treats the patient, the
 * Heal roll, first aid, and care for the Frail (p.48).
 */
import { postSpellCard } from "../combat/spell-card.mjs";
import { postCheck } from "../combat/check-card.mjs";
import { checkBonus, effectiveSkill } from "../rules/effects.mjs";
import { polymathLevel, skillDice, specialistSkills } from "../rules/foci.mjs";

const SYSTEM = "wwn-auto";

/** The character doing the treating: a selected token's, else the player's own. Warns when there is none. */
export function findHealer(patient) {
  const selected = (canvas.tokens?.controlled ?? []).map(t => t.actor);
  const healer = selected.find(a => a?.isOwner && a !== patient && a.type === "character")
    ?? (game.user.character !== patient ? game.user.character : null);
  if (!healer) ui.notifications.warn(game.i18n.localize("WWN.Mortal.noHealer"));
  return healer ?? null;
}

/** A character's Heal skill, -1 when untrained. */
export function healLevel(actor) {
  const skill = actor.items.find(i => i.type === "skill" && i.name.toLowerCase() === "heal");
  return effectiveSkill(actor.system.rules, "heal", skill?.system.level ?? -1);
}

/** Roll Int/Heal or Dex/Heal, whichever is better (or only the attributes given), and post it. `data` tells the GM's client what a success does. */
export async function rollHeal(healer, { label, difficulty, data, attributes = ["int", "dex"] }) {
  // The same dice and level as a Heal check from the sheet.
  const foci = healer.system.foci ?? {};
  const level = polymathLevel(foci, healLevel(healer), false);
  const dice = skillDice(foci, "heal", specialistSkills(healer.items));
  const mod = Math.max(...attributes.map(a => healer.system.attributes[a].mod));
  const bonus = checkBonus(healer.system.rules, "heal");
  const roll = await new Roll(`${dice} + @level + @mod${bonus ? " + @bonus" : ""}`, { level, mod, bonus }).evaluate();
  return postCheck({
    actor: healer, roll, label,
    target: game.i18n.format("WWN.Check.difficulty", { value: difficulty }), success: roll.total >= difficulty,
    hook: "wwn.skillCheck", data: { skill: "Heal", difficulty, ...data }
  });
}

/** Difficulty to end someone's Frailty with an hour's work. */
const FRAILTY_DIFFICULTY = 10;

/** Who the healer can tend: the targeted creatures, or the player characters on the scene. */
function patients(healer) {
  const targeted = [...game.user.targets ?? []].map(t => t.actor);
  const party = (canvas.tokens?.placeables ?? []).map(t => t.actor).filter(a => a?.type === "character" && a.hasPlayerOwner);
  const list = targeted.length ? targeted : [...party, healer];
  return [...new Set(list)].filter(a => a?.system.hp);
}

/** Tend an ally: ask who and how, then roll it. */
export async function tendAlly(healer) {
  const list = patients(healer);
  const t = key => game.i18n.localize(`WWN.Heal.${key}`);
  const ways = ["firstAid", ...((healer.system.foci?.["gifted-chirurgeon"] ?? 0) >= 2 ? ["gift"] : []), "frailty"];
  const answer = await foundry.applications.api.DialogV2.prompt({
    window: { title: game.i18n.localize("WWN.Combat.tend.name"), icon: "fa-solid fa-kit-medical" },
    content: `<div class="wwn-auto wwn-dialog">
      <label>${t("patient")} <select name="patient">${list.map((a, i) => `<option value="${i}">${foundry.utils.escapeHTML(a.name)} (${a.system.hp.value}/${a.system.hp.max})</option>`).join("")}</select></label>
      <label>${t("way")} <select name="way">${ways.map(w => `<option value="${w}">${t(w)}</option>`).join("")}</select></label></div>`,
    rejectClose: false,
    ok: {
      label: game.i18n.localize("WWN.Check.roll"),
      callback: (event, button) => ({ patient: Number(button.form.elements.patient.value), way: button.form.elements.way.value })
    }
  });
  const patient = answer && list[answer.patient];
  if (!patient) return null;
  return answer.way === "frailty" ? treatFrailty(healer, patient) : firstAid(healer, patient, { gift: answer.way === "gift" });
}

/**
 * First aid: 1d6 + Heal for one System Strain, twice that from a Gifted Chirurgeon.
 * At level 2 their gift heals 1d6 + Heal in a fight and counts as magical healing.
 */
export function firstAid(healer, patient, { gift = false } = {}) {
  const level = healLevel(healer);
  const roll = `1d6 ${level < 0 ? "-" : "+"} ${Math.abs(level)}`;
  const doubled = !gift && healer.system.foci?.["gifted-chirurgeon"];
  const label = game.i18n.localize(gift ? "WWN.Heal.gift" : "WWN.Heal.firstAid");
  const treatment = {
    name: label, img: "icons/svg/heal.svg", uuid: healer.uuid,
    system: { damage: doubled ? `2 * (${roll})` : roll, healing: true, strain: 1, mundane: !gift, save: "", onSave: "none", description: "" }
  };
  return postSpellCard(healer, treatment, [game.i18n.localize(gift ? "WWN.Heal.giftLine" : "WWN.Heal.firstAidLine")], {
    targets: [{ tokenUuid: null, name: patient.name, actor: patient }], hook: "wwn.heal"
  });
}

/** An hour's work to end Frailty. Each Frailty allows one try; the GM's client records it. */
export function treatFrailty(healer, patient) {
  const no = !patient.system.frail ? "notFrail" : patient.getFlag(SYSTEM, "frailTreated") ? "frailTried" : null;
  if (no) return ui.notifications.warn(game.i18n.format(`WWN.Heal.${no}`, { name: patient.name }));
  return rollHeal(healer, {
    label: game.i18n.format("WWN.Heal.frailtyLabel", { name: patient.name }), difficulty: FRAILTY_DIFFICULTY,
    data: { treatsFrailty: patient.uuid }
  });
}

/** Carry out a Frailty treatment. Runs on the active GM's client. */
export async function recordFrailty(check) {
  const patient = await fromUuid(check.treatsFrailty);
  if (!patient?.system.frail || patient.getFlag(SYSTEM, "frailTreated")) return;
  if (check.success) await patient.update({ "system.frail": false });
  else await patient.setFlag(SYSTEM, "frailTreated", true);
}
