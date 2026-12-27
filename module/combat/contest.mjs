/** Opposed checks: both sides roll at once and share one chat card. */
import { isSecretCreature } from "../secrecy.mjs";

const TEMPLATE = "systems/wwn-auto/templates/chat/contest-card.hbs";

/**
 * Roll one side's 2d6 check.
 * @param {Actor} actor
 * @param {{dice:string, bonus:number}} pair   from bestPair
 * @param {number} [modifier]
 */
export async function rollSide(actor, pair, modifier = 0) {
  const roll = await new Roll(`${pair.dice} + @bonus`, { bonus: pair.bonus + modifier }).evaluate();
  return { actor, roll, total: roll.total, name: actor.name };
}

/**
 * Post the card of an opposed check.
 * @param {object} opts
 * @param {Actor} opts.actor          whose card it is
 * @param {string} opts.label
 * @param {Array<{actor:Actor, roll:Roll, total:number, name:string}>} opts.sides
 * @param {string[]} opts.lines       plain text
 * @param {object} opts.data          kept on the message, for the GM's client to carry out
 * @param {boolean} [opts.holds]      show the buttons of a grapple
 */
export async function postContest({ actor, label, sides, lines, data, holds = false }) {
  const content = await foundry.applications.handlebars.renderTemplate(TEMPLATE, {
    label, lines, holds,
    // A creature's bonus stays with the GM.
    sides: sides.map(s => ({ name: s.name, total: s.total, formula: isSecretCreature(s.actor) ? "" : s.roll.formula }))
  });
  const message = await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }), content, rolls: sides.map(s => s.roll), sound: CONFIG.sounds.dice,
    flags: { "wwn-auto": { contest: data } }
  });
  Hooks.callAll("wwn.contest", { message, actor, ...data });
  return message;
}
