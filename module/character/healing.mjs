/** Medical checks one character makes for another: who treats the patient, and the roll. */
import { postCheck } from "../combat/check-card.mjs";
import { checkBonus, effectiveSkill } from "../rules/effects.mjs";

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

/** Roll Int/Heal or Dex/Heal, whichever is better, and post it. `data` tells the GM's client what a success does. */
export async function rollHeal(healer, { label, difficulty, data }) {
  const level = healLevel(healer);
  const mod = Math.max(healer.system.attributes.int.mod, healer.system.attributes.dex.mod);
  const bonus = checkBonus(healer.system.rules, "heal");
  const roll = await new Roll(bonus ? "2d6 + @level + @mod + @bonus" : "2d6 + @level + @mod", { level, mod, bonus }).evaluate();
  return postCheck({
    actor: healer, roll, label,
    target: game.i18n.format("WWN.Check.difficulty", { value: difficulty }), success: roll.total >= difficulty,
    hook: "wwn.skillCheck", data: { skill: "Heal", difficulty, ...data }
  });
}
