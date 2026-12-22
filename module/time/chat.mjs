import { gmOnly } from "../secrecy.mjs";

/**
 * Post a card about time, travel or exploration.
 * @param {{title:string, lines?:string[], secret?:boolean, actor?:Actor, rolls?:Roll[]}} opts  lines may hold HTML; escape names before passing them
 */
export async function postTimeCard({ title, lines = [], secret = false, actor = null, rolls = [] }) {
  const content = `<div class="wwn-auto wwn-card notice-card"><header class="card-header"><h3>${title}</h3></header>`
    + `<ul class="notice-lines">${lines.map(l => `<li>${l}</li>`).join("")}</ul></div>`;
  return ChatMessage.create({
    speaker: actor ? ChatMessage.getSpeaker({ actor }) : { alias: game.i18n.localize("WWN.Time.speaker") },
    content, rolls,
    ...(rolls.length ? { sound: CONFIG.sounds.dice } : {}),
    ...(secret ? gmOnly() : {})
  });
}

export const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
export const L = key => game.i18n.localize(key);
export const F = (key, data) => game.i18n.format(key, data);
