/** One-time notice shown to the GM: fan-made, private use only. */
export function showFanNotice() {
  if (!game.user.isGM || game.settings.get("wwn-auto", "noticeShown")) return;
  ChatMessage.create({
    whisper: [game.user.id],
    speaker: { alias: game.system.title },
    content: `<p>${game.i18n.localize("WWN.Notice.fanMade")}</p>`
  });
  game.settings.set("wwn-auto", "noticeShown", true);
}

export function registerNoticeSetting() {
  game.settings.register("wwn-auto", "noticeShown", {
    scope: "world", config: false, type: Boolean, default: false
  });
}
