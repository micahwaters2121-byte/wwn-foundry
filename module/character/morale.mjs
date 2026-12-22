/**
 * Automatic Morale and Instinct checks for creatures in combat. The active GM's
 * client watches the fight, rolls once per side for Morale and once per creature
 * for Instinct, and posts one card. Hidden creatures' cards go to the GM only.
 */
import { gmOnly, isSecretCreature } from "../secrecy.mjs";
import { instinctTriggers, moraleHolds } from "../rules/checks.mjs";
import { sideOf } from "../rules/initiative.mjs";
import { instinctKind, moraleTriggers, UNDISCIPLINED } from "../rules/morale.mjs";
import { setCondition } from "./conditions.mjs";
import { rollToolTable } from "./tables.mjs";
import { isLeadGM } from "../lead-window.mjs";

const SYSTEM = "wwn-auto";
const mode = () => game.settings.get(SYSTEM, "autoMorale");
const pending = new Map();

const sideFor = c => sideOf({ disposition: c.token?.disposition ?? -1, playerOwned: c.actor?.hasPlayerOwner ?? false });
const isOut = c => c.defeated || (c.actor?.system.hp?.value ?? 1) <= 0;
const canCheck = c => c.actor?.type === "npc" && !isOut(c);

/**
 * Check a group and post the results.
 * @param {Combatant[]} group
 * @param {object} opts
 * @param {string|null} opts.reason   lang key for why Morale is checked; null to skip Morale
 * @param {boolean} opts.instinct     also roll Instinct for those who hold
 */
export async function checkGroup(group, { reason = null, instinct = false, instinctReason = null, manual = false } = {}) {
  // Broken creatures are done, unless the GM checks again by hand to see if they rally.
  const fighters = group.filter(canCheck)
    .filter(c => !c.actor.statuses.has("broken") && (!c.getFlag(SYSTEM, "broken") || (manual && reason)));
  if (!fighters.length || (!reason && !instinct)) return null;
  const secret = fighters.some(c => isSecretCreature(c.actor));
  const rolls = [];
  let morale = null;
  if (reason) {
    morale = await new Roll("2d6").evaluate();
    rolls.push(morale);
  }
  const targets = [];
  for (const c of fighters) {
    const { actor } = c;
    const row = { actorUuid: actor.uuid, name: c.name, morale: actor.system.morale, broke: false, acted: false, action: "" };
    if (morale) row.broke = !moraleHolds(morale.total, actor.system.morale);
    if (instinct && !row.broke && actor.system.instinct > 0) {
      const roll = await new Roll("1d10").evaluate();
      rolls.push(roll);
      row.acted = instinctTriggers(roll.total, actor.system.instinct);
      row.instinctRoll = roll.total;
      if (row.acted) {
        const kind = actor.getFlag(SYSTEM, "instinctKind") || instinctKind({
          type: actor.system.creatureType, name: actor.name, instinct: actor.system.instinct,
          caster: actor.items.some(i => i.type === "spell" || i.type === "art")
        });
        row.action = (await rollToolTable("instinct", { instinctKind: kind }))?.text ?? "";
      }
    }
    // A token icon would tell players the result, so hidden creatures are marked in the GM's tracker instead.
    if (secret && morale && row.broke !== !!c.getFlag(SYSTEM, "broken")) await c.setFlag(SYSTEM, "broken", row.broke);
    if (!secret && row.broke) await setCondition(actor, "broken", true);
    if (!secret && row.acted) await setCondition(actor, "instinct", true, { value: 1, units: "rounds" });
    targets.push(row);
  }
  const content = await foundry.applications.handlebars.renderTemplate("systems/wwn-auto/templates/character/morale-card.hbs", {
    title: game.i18n.localize(morale ? "WWN.Morale.title" : "WWN.Morale.instinctTitle"),
    reason: game.i18n.localize(reason ?? instinctReason ?? "WWN.Morale.reason.manual"), total: morale?.total ?? null, targets
  });
  return ChatMessage.create({
    speaker: { alias: game.i18n.localize("WWN.Morale.speaker") }, content, rolls, sound: CONFIG.sounds.dice,
    flags: { [SYSTEM]: { morale: { targets } } }, ...(secret ? gmOnly() : {})
  });
}

async function reviewCombat(combat) {
  if (!combat.started || !game.combats.has(combat.id)) return;
  const done = foundry.utils.deepClone(combat.getFlag(SYSTEM, "morale") ?? {});
  const checks = [];
  for (const side of ["hostile", "neutral", "party"]) {
    const group = combat.combatants.filter(c => sideFor(c) === side);
    if (!group.some(canCheck)) continue;
    const reasons = moraleTriggers(group.map(c => ({
      defeated: isOut(c), hp: c.actor?.system.hp?.value ?? 0, maxHp: c.actor?.system.hp?.max ?? 0
    })), done[side]);
    if (!reasons.length) continue;
    done[side] = { ...done[side], ...Object.fromEntries(reasons.map(r => [r, true])) };
    // Losing half a group at one blow is one check, not two.
    checks.push([group, `WWN.Morale.reason.${reasons.at(-1)}`]);
  }
  if (!checks.length) return;
  await combat.setFlag(SYSTEM, "morale", done);
  for (const [group, reason] of checks) await checkGroup(group, { reason, instinct: mode() === "both" });
}

/** Wait a moment so a blast that drops several creatures counts once. */
function queueReview(combat) {
  if (!isLeadGM() || mode() === "off" || !combat?.started) return;
  clearTimeout(pending.get(combat.id));
  pending.set(combat.id, setTimeout(() => {
    pending.delete(combat.id);
    reviewCombat(combat).catch(err => console.error("wwn-auto | Morale check failed", err));
  }, 600));
}

export function registerMorale() {
  game.settings.register(SYSTEM, "autoMorale", {
    name: "WWN.Settings.autoMorale.name", hint: "WWN.Settings.autoMorale.hint",
    scope: "world", config: true, type: String, default: "both",
    choices: { both: "WWN.Settings.autoMorale.both", morale: "WWN.Settings.autoMorale.morale", off: "WWN.Settings.autoMorale.off" }
  });

  Hooks.on("updateActor", (actor, change) => {
    if (foundry.utils.getProperty(change, "system.hp.value") === undefined) return;
    for (const combat of game.combats) if (combat.combatants.some(c => c.actor === actor)) queueReview(combat);
  });
  Hooks.on("updateCombatant", (combatant, change) => {
    if (change.defeated) queueReview(combatant.combat);
  });
  // Second round: the undisciplined may lose their heads.
  Hooks.on("updateCombat", (combat, change) => {
    if (!isLeadGM() || mode() !== "both" || change.round !== 2 || combat.getFlag(SYSTEM, "secondRound")) return;
    combat.setFlag(SYSTEM, "secondRound", true);
    checkGroup(combat.combatants.filter(c => canCheck(c) && c.actor.system.instinct >= UNDISCIPLINED), {
      instinct: true, instinctReason: "WWN.Morale.reason.secondRound"
    });
  });
  // A Morale check rolled by hand from the sheet also shakes the creature's judgment.
  Hooks.on("wwn.morale", ({ actor, success }) => {
    if (!game.user.isGM || mode() !== "both" || !success) return;
    if (game.combat?.started && game.combat.combatants.some(c => c.actor === actor) && actor.system.instinct > 0) actor.rollInstinct();
  });

  // Hidden creatures that broke: a mark only the GM sees. Clicking it clears the result.
  Hooks.on("renderCombatTracker", (app, element) => {
    const root = element instanceof HTMLElement ? element : element[0];
    if (!game.user.isGM || !game.combat) return;
    for (const c of game.combat.combatants) {
      if (!c.getFlag(SYSTEM, "broken")) continue;
      const name = root.querySelector(`[data-combatant-id="${c.id}"] .token-name`);
      if (!name || name.querySelector(".wwn-broken")) continue;
      const mark = document.createElement("a");
      mark.className = "wwn-broken";
      mark.textContent = game.i18n.localize("WWN.Cond.broken");
      mark.dataset.tooltip = game.i18n.localize("WWN.Morale.clearBroken");
      mark.addEventListener("click", event => {
        event.stopPropagation();
        c.setFlag(SYSTEM, "broken", false);
      });
      name.append(mark);
    }
  });

  // Buttons for everything the system can't see: terrifying magic, bait, taunts, tricks.
  Hooks.on("renderCombatTracker", (app, element) => {
    const root = element instanceof HTMLElement ? element : element[0];
    if (!game.user.isGM || !game.combat?.started || root.querySelector(".wwn-morale-bar")) return;
    const bar = document.createElement("div");
    bar.className = "wwn-morale-bar wwn-auto";
    for (const [key, opts] of [["morale", { reason: "WWN.Morale.reason.manual", instinct: false }], ["instinct", { instinct: true }]]) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = game.i18n.localize(`WWN.Morale.button.${key}`);
      button.dataset.tooltip = game.i18n.localize("WWN.Morale.buttonHint");
      button.addEventListener("click", () => {
        const chosen = canvas.tokens?.controlled.map(t => t.document.id) ?? [];
        const enemies = game.combat.combatants.filter(c => chosen.length ? chosen.includes(c.tokenId) : sideFor(c) === "hostile");
        checkGroup(enemies, { ...opts, manual: true });
      });
      bar.append(button);
    }
    (root.querySelector(".combat-tracker") ?? root.lastElementChild ?? root).before(bar);
  });
}
