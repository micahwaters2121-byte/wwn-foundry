/**
 * Hit points lost and regained through chat cards, shared by attacks and
 * spells. Each change returns what undoing it needs.
 */
import { applyHp } from "../rules/attack.mjs";
import { hasRule } from "../rules/effects.mjs";
import { luckyReady } from "../rules/foci.mjs";

const SYSTEM = "wwn-auto";
/** Once-a-day abilities that stop a fall to 0 HP (heroic.mjs sets the flags). */
const LAST_STANDS = ["unbrokenUsed", "dieHardUsed"];

/**
 * Take hit points from an actor. Lucky may turn the blow aside, and any damage
 * kills a Mortally Wounded character (p.48).
 * @returns {Promise<object>} the record undoHarm needs
 */
export async function harm(actor, amount, { luckDeclined = false, poison = null } = {}) {
  const before = actor.system.hp.value;
  const dying = actor.type === "character" && !!actor.statuses?.has("mortallyWounded");
  const now = game.time?.worldTime ?? 0;
  // Lucky: once a week a blow that would drop the character fails to connect.
  if (amount > 0 && amount >= before && (before > 0 || dying) && !luckDeclined && actor.type === "character"
      && luckyReady(actor.system.foci, actor.getFlag(SYSTEM, "luckyUsed") ?? null, now)) {
    await actor.setFlag(SYSTEM, "luckyUsed", now);
    return { amount: 0, lost: 0, lucky: true };
  }
  if (dying && amount > 0) {
    await actor.toggleStatusEffect("mortallyWounded", { active: false });
    await actor.toggleStatusEffect("dead", { active: true, overlay: true });
    return { amount, lost: 0, killed: true };
  }
  const used = LAST_STANDS.filter(k => actor.getFlag(SYSTEM, k));
  const frail = !!actor.system.frail;
  const after = applyHp(actor.system.hp, amount);
  // Poison kills more slowly than a wound: the options tell the fall what it is.
  await actor.update({ "system.hp.value": after }, poison ? { wwnPoison: { minutes: poison.minutes, difficulty: poison.difficulty } } : {});
  // Unbroken and Die Hard stop the fall at 1 HP.
  const stand = LAST_STANDS.find(k => actor.getFlag(SYSTEM, k) && !used.includes(k)) ?? null;
  const felled = before > 0 && after <= 0 && !stand;
  // Someone who stabilizes alone is soon back at 1 HP and Frail, which Undo takes back too.
  const alone = felled && !frail && actor.type === "character" && stabilizesAlone(actor);
  return { amount, lost: before - (stand ? 1 : after), ...(stand ? { stand } : {}), ...(felled ? { felled } : {}), ...(alone ? { alone } : {}) };
}

/** Give back what harm took. */
export async function undoHarm(actor, applied) {
  // The week's luck, or the day's last stand, is ready again.
  if (applied.lucky) return actor.unsetFlag(SYSTEM, "luckyUsed");
  if (applied.killed) {
    await actor.toggleStatusEffect("dead", { active: false });
    return actor.toggleStatusEffect("mortallyWounded", { active: true });
  }
  const recovered = applied.alone && actor.system.frail && actor.system.hp.value > 0;
  // Only what was actually lost, so damage past 0 HP isn't healed back.
  const lost = (applied.lost ?? applied.amount) - (recovered ? 1 : 0);
  await actor.update({ "system.hp.value": applyHp(actor.system.hp, -lost), ...(recovered ? { "system.frail": false } : {}) });
  if (recovered) await actor.toggleStatusEffect("unconscious", { active: false });
  if (applied.stand) await actor.unsetFlag(SYSTEM, applied.stand);
}

/**
 * Give an actor hit points for some System Strain.
 * Magical healing also ends Frailty (p.48); first aid doesn't.
 * @returns {Promise<object|null>} the record undoHeal needs, or null when it does no good
 */
export async function heal(actor, amount, { strain = 0, magical = true } = {}) {
  const { hp, frail } = actor.system;
  const pool = actor.type === "character" ? actor.system.strain : null;
  const cures = magical && !!frail;
  // First aid can't help the dying: they must be stabilized first.
  if (!magical && actor.statuses?.has("mortallyWounded")) {
    ui.notifications.warn(game.i18n.format("WWN.Heal.dying", { name: actor.name }));
    return null;
  }
  if (hp.value >= hp.max && !cures) {
    ui.notifications.info(game.i18n.format("WWN.Heal.unhurt", { name: actor.name }));
    return null;
  }
  if (pool && strain && pool.value + strain > pool.max) {
    ui.notifications.warn(game.i18n.format("WWN.Heal.noStrain", { name: actor.name }));
    return null;
  }
  const after = applyHp(hp, -Math.max(0, amount));
  const record = { amount: Math.max(0, amount), gained: after - hp.value, strain: pool ? strain : 0, cured: cures };
  const change = { "system.hp.value": after };
  if (record.strain) change["system.strain.value"] = pool.value + strain;
  if (cures) change["system.frail"] = false;
  await actor.update(change);
  // Someone stabilized but still down can get up at once.
  if (cures && actor.statuses?.has("unconscious")) await actor.toggleStatusEffect("unconscious", { active: false });
  return record;
}

/** Take healing back, with its Strain. */
export async function undoHeal(actor, record) {
  const change = { "system.hp.value": Math.max(0, actor.system.hp.value - record.gained) };
  if (record.strain) change["system.strain.value"] = Math.max(0, actor.system.strain.value - record.strain);
  if (record.cured) change["system.frail"] = true;
  return actor.update(change);
}

/** Whether someone stabilizes on their own instead of dying: Die Hard, or an item's rule. */
export const stabilizesAlone = actor => !!actor.system.foci?.["die-hard"] || hasRule(actor.system.rules, "autoStabilize");
