import { gmOnly } from "../secrecy.mjs";
/**
 * Chat cards for checks: skill checks, saves, Morale and Instinct.
 */
const TEMPLATE = "systems/wwn-auto/templates/chat/check-card.hbs";

/**
 * Post a check card.
 * @param {object} opts
 * @param {Actor} opts.actor
 * @param {Roll} opts.roll
 * @param {string} opts.label        what was rolled
 * @param {string} [opts.target]     what it was rolled against, e.g. "Difficulty 8"
 * @param {boolean|null} [opts.success]
 * @param {string} [opts.successLabel]
 * @param {string} [opts.failureLabel]
 * @param {string} opts.hook         hook name fired after posting, e.g. "wwn.save"
 * @param {object} [opts.data]       extra data for the hook and message flags
 */
export async function postCheck({
  actor, roll, label, target = "", success = null, successLabel, failureLabel, hook, data = {}, secret = false, reroll = null,
  legendary = null, total = roll.total
}) {
  const outcome = success === null ? null : (success ? "success" : "failure");
  const outcomeLabel = outcome === null ? "" : game.i18n.localize(success
    ? (successLabel ?? "WWN.Roll.success")
    : (failureLabel ?? "WWN.Roll.failure"));
  const content = await foundry.applications.handlebars.renderTemplate(TEMPLATE, {
    label, target, total, formula: roll.formula, outcome, outcomeLabel, reroll, legendary
  });
  const message = await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content,
    rolls: [roll],
    sound: CONFIG.sounds.dice,
    flags: { "wwn-auto": { check: { kind: hook, label, total, success, ...data, ...(reroll ? { reroll } : {}), ...(legendary ? { legendary } : {}) } } },
    ...(secret ? gmOnly() : {})
  });
  Hooks.callAll(hook, { message, actor, roll, success, ...data });
  return message;
}

/** Post a plain notice card (Effort spent, rest taken, and so on). The label is plain text; lines and body are HTML; flags are the system's own. */
export async function postNotice({ actor, label, lines = [], body = "", hook = null, data = {}, flags = null }) {
  const content = `<div class="wwn-auto wwn-card notice-card"><header class="card-header"><h3>${foundry.utils.escapeHTML(String(label))}</h3></header>`
    + (lines.length ? `<ul class="notice-lines">${lines.map(l => `<li>${l}</li>`).join("")}</ul>` : "")
    + (body ? `<details class="card-body"><summary>${game.i18n.localize("WWN.Card.details")}</summary>${body}</details>` : "")
    + "</div>";
  const message = await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }), content, ...(flags ? { flags: { "wwn-auto": flags } } : {})
  });
  if (hook) Hooks.callAll(hook, { message, actor, ...data });
  return message;
}

/**
 * Masterful Expertise (full Experts): once per scene, reroll a skill check from
 * its card. Only the actor's owners see the button.
 */
export function registerCheckCards() {
  // Legendary Expertise (Heroic Experts): once per scene, a non-combat check of difficulty
  // 12 or less succeeds; otherwise (opposed checks) roll again and keep the better.
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const check = message.getFlag("wwn-auto", "check");
    const button = html.querySelector("[data-wwn-legendary]");
    if (!button) return;
    const actor = game.actors.get(message.speaker?.actor);
    if (!check?.legendary || !actor?.isOwner || actor.getFlag("wwn-auto", "legendaryExpertise")) {
      button.remove();
      return;
    }
    button.addEventListener("click", async event => {
      event.preventDefault();
      button.disabled = true;
      await actor.setFlag("wwn-auto", "legendaryExpertise", true);
      const { itemId, difficulty } = check.legendary;
      if (difficulty && difficulty <= 12) {
        return postNotice({ actor, label: game.i18n.localize("WWN.Check.legendary"), lines: [game.i18n.format("WWN.Check.legendarySuccess", { name: actor.name, check: check.label })] });
      }
      return actor.rollSkill(itemId, { ...check.legendary, prompt: false, rerolled: true, keepBest: check.total });
    });
  });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const check = message.getFlag("wwn-auto", "check");
    const button = html.querySelector("[data-wwn-reroll]");
    if (!button) return;
    const actor = game.actors.get(message.speaker?.actor);
    if (!check?.reroll || !actor?.isOwner || actor.getFlag("wwn-auto", "masterfulExpertise")) {
      button.remove();
      return;
    }
    button.addEventListener("click", async event => {
      event.preventDefault();
      button.disabled = true;
      await actor.setFlag("wwn-auto", "masterfulExpertise", true);
      return actor.rollSkill(check.reroll.itemId, { ...check.reroll, prompt: false, rerolled: true, keepBest: check.total });
    });
  });
}
