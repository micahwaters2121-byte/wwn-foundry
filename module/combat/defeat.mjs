import { isLeadGM } from "../lead-window.mjs";
/**
 * Marks creatures dead (token overlay and combat tracker) when they drop to 0 HP,
 * and lifts it again if they are healed. Runs on the active GM's client only.
 */

export function registerDefeat() {
  Hooks.on("updateActor", async (actor, change) => {
    if (!isLeadGM() || actor.type !== "npc") return;
    if (foundry.utils.getProperty(change, "system.hp.value") === undefined) return;
    const dead = actor.system.hp.value <= 0;
    const id = CONFIG.specialStatusEffects.DEFEATED ?? "dead";
    if (actor.statuses.has(id) !== dead) await actor.toggleStatusEffect(id, { active: dead, overlay: true });
    for (const combat of game.combats) {
      const updates = combat.combatants
        .filter(c => c.actor === actor)
        .filter(c => c.defeated !== dead)
        .map(c => ({ _id: c.id, defeated: dead }));
      if (updates.length) await combat.updateEmbeddedDocuments("Combatant", updates);
    }
  });
}
