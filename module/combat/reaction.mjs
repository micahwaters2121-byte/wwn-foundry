/**
 * Reaction rolls: how a group of creatures feels about the party when they
 * meet. Run by the GM from Token Action HUD or from Foundry's own token HUD.
 */
import { bestGreeter, groupLabel, reactionBand } from "../rules/reaction.mjs";
import { ruleTotal } from "../rules/effects.mjs";
import { gmOnly, hideEnemyInfo } from "../secrecy.mjs";

const SYSTEM = "wwn-auto";
const TEMPLATE = "systems/wwn-auto/templates/chat/reaction-card.hbs";
/** Focus that improves reaction rolls by 1 while its owner is present. */
const REACTION_FOCUS = "well met";

/** The creatures meant: the given or selected tokens, or the targeted ones if none of those is a creature. */
function creatureTokens(tokens) {
  const creatures = list => [...(list ?? [])].filter(t => t?.actor?.type === "npc");
  const chosen = creatures(tokens ?? canvas.tokens?.controlled);
  return chosen.length ? chosen : creatures(game.user.targets);
}

/** Player characters who could do the talking: those on the scene, or everyone's assigned characters. */
function partyActors() {
  const isPc = a => a?.type === "character" && a.hasPlayerOwner;
  const onScene = (canvas.tokens?.placeables ?? []).map(t => t.actor).filter(isPc);
  const actors = onScene.length ? onScene : game.users.map(u => u.character).filter(isPc);
  return [...new Map(actors.map(a => [a.id, a])).values()];
}

/**
 * Roll 2d6 for a group's reaction, plus the greeter's Charisma modifier.
 * @param {Iterable<Token|TokenDocument>} [tokens]  defaults to the selected tokens, then the targeted ones
 * @param {object} [options]
 * @param {boolean} [options.prompt]   ask who greets them and for a modifier
 * @param {Actor|null} [options.greeter]
 * @param {number} [options.modifier]
 * @returns {Promise<{total:number, band:string, message:ChatMessage}|null>}
 */
export async function rollReaction(tokens, { prompt = true, greeter = null, modifier = 0 } = {}) {
  if (!game.user.isGM) return null;
  const group = creatureTokens(tokens);
  if (!group.length) {
    ui.notifications.warn(game.i18n.localize("WWN.Reaction.noTokens"));
    return null;
  }
  const label = groupLabel(group.map(t => t.name));
  if (prompt) {
    const choice = await promptReaction(label);
    if (!choice) return null;
    ({ greeter, modifier } = choice);
  }
  const roll = await new Roll("2d6 + @cha + @modifier", {
    cha: greeter?.system.attributes?.cha?.mod ?? 0, modifier
  }).evaluate();
  const band = reactionBand(roll.total);
  const content = await foundry.applications.handlebars.renderTemplate(TEMPLATE, {
    label, band, bandLabel: `WWN.Reaction.${band}.name`, bandHint: `WWN.Reaction.${band}.hint`,
    greeter: greeter?.name, total: roll.total, formula: roll.formula
  });
  const message = await ChatMessage.create({
    speaker: { alias: game.i18n.localize("WWN.Reaction.title") },
    content,
    rolls: [roll],
    sound: CONFIG.sounds.dice,
    flags: { [SYSTEM]: { check: { kind: "wwn.reaction", label, total: roll.total, band } } },
    ...(hideEnemyInfo() ? gmOnly() : {})
  });
  const result = { total: roll.total, band, message };
  Hooks.callAll("wwn.reaction", { ...result, roll, tokens: group, greeter });
  return result;
}

async function promptReaction(label) {
  const escape = text => Handlebars.escapeExpression(text);
  const party = partyActors();
  const greeters = party.map(actor => ({ actor, id: actor.id, mod: actor.system.attributes?.cha?.mod ?? 0 }));
  const best = bestGreeter(greeters);
  const focus = party.some(a => a.items.some(i => i.type === "focus" && i.name.trim().toLowerCase() === REACTION_FOCUS));
  // The best of anything else that helps while its owner is present.
  const bonus = (focus ? 1 : 0) + Math.max(0, ...party.map(a => ruleTotal(a.system.rules, "reaction")));
  const signed = n => (n < 0 ? `−${-n}` : `+${n}`);
  const options = greeters.map(g =>
    `<option value="${g.id}"${g === best ? " selected" : ""}>${escape(g.actor.name)} (${signed(g.mod)})</option>`).join("");
  return foundry.applications.api.DialogV2.prompt({
    window: { title: game.i18n.localize("WWN.Reaction.title"), icon: "fa-solid fa-comments" },
    content: `<div class="wwn-auto wwn-dialog">
      <p class="hint">${escape(label)}</p>
      <label>${game.i18n.localize("WWN.Reaction.greeter")} <select name="greeter">
        <option value="">${game.i18n.localize("WWN.Reaction.nobody")}</option>${options}</select></label>
      <label>${game.i18n.localize("WWN.Check.modifier")} <input type="number" name="modifier" value="${bonus}"></label>
      ${focus ? `<p class="hint">${game.i18n.localize("WWN.Reaction.focusHint")}</p>` : ""}
      ${bonus > (focus ? 1 : 0) ? `<p class="hint">${game.i18n.format("WWN.Reaction.presenceHint", { bonus: bonus - (focus ? 1 : 0) })}</p>` : ""}
    </div>`,
    rejectClose: false,
    ok: {
      label: game.i18n.localize("WWN.Check.roll"),
      callback: (event, button) => ({
        greeter: party.find(a => a.id === button.form.elements.greeter.value) ?? null,
        modifier: Number(button.form.elements.modifier.value) || 0
      })
    }
  });
}

/** Adds a reaction roll button to Foundry's own token HUD for the GM. */
export function registerReactions() {
  CONFIG.WWN.rollReaction = rollReaction;
  Hooks.on("renderTokenHUD", (app, html) => {
    const token = app.object;
    if (!game.user.isGM || token?.actor?.type !== "npc") return;
    const root = html instanceof HTMLElement ? html : html[0];
    const column = root?.querySelector(".col.left");
    if (!column || column.querySelector("[data-wwn-reaction]")) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "control-icon";
    button.dataset.wwnReaction = "";
    button.dataset.tooltip = game.i18n.localize("WWN.Reaction.button");
    button.setAttribute("aria-label", button.dataset.tooltip);
    button.innerHTML = '<i class="fa-solid fa-comments" inert></i>';
    button.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();
      const selected = canvas.tokens.controlled;
      rollReaction(selected.includes(token) ? selected : [token]);
    });
    column.append(button);
  });
}
