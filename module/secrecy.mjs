/** Keeps enemy information (AC, Morale, Instinct, initiative) from players. */
const SYSTEM = "wwn-auto";

export function registerSecrecySetting() {
  game.settings.register(SYSTEM, "hideEnemyInfo", {
    name: "WWN.Settings.hideEnemyInfo.name",
    hint: "WWN.Settings.hideEnemyInfo.hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: true
  });

  // Players still see turn order, but not a hidden creature's initiative number.
  Hooks.on("renderCombatTracker", (app, html) => {
    if (game.user.isGM || !hideEnemyInfo()) return;
    const root = html instanceof HTMLElement ? html : html[0];
    for (const combatant of game.combat?.combatants ?? []) {
      if (!isSecretCreature(combatant.actor)) continue;
      const row = root?.querySelector(`[data-combatant-id="${combatant.id}"]`);
      row?.querySelectorAll(".token-initiative .initiative, .token-initiative").forEach(el => {
        if (el.classList.contains("initiative") || !el.querySelector(".initiative")) el.textContent = "";
      });
    }
  });
}

export function hideEnemyInfo() {
  return game.settings.get(SYSTEM, "hideEnemyInfo");
}

/** True for a creature no player owns, when the setting is on. */
export function isSecretCreature(actor) {
  return hideEnemyInfo() && !!actor && actor.type === "npc" && !actor.hasPlayerOwner;
}

/** Chat message fields that whisper a message to the GMs only. */
export function gmOnly() {
  return { whisper: ChatMessage.getWhisperRecipients("GM").map(u => u.id), blind: false };
}
