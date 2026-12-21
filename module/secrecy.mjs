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
