/**
 * Shoving and grappling (WWN core rules, p.43). Each starts with an attack that
 * does no damage; its card then offers the opposed check. A hold is a pair of
 * Active Effects, one on each creature, that go together.
 */
import { bestPair } from "../character/best-pair.mjs";
import { isLeadGM } from "../lead-window.mjs";
import { isRangedWeapon } from "../rules/attack.mjs";
import { SIZE_PENALTY, beats } from "../rules/hazards.mjs";
import { setCondition } from "../character/conditions.mjs";
import { markContested, rollAttack } from "./attack-card.mjs";
import { postNotice } from "./check-card.mjs";
import { postContest, rollSide } from "./contest.mjs";
import { postSpellCard } from "./spell-card.mjs";
import { unarmedDamage, unarmedWeapon } from "./unarmed.mjs";

const SYSTEM = "wwn-auto";
const HOLD_IMG = "icons/svg/trap.svg";
const DOWN = ["dead", "unconscious", "mortallyWounded"];

const T = (key, data) => (data ? game.i18n.format(`WWN.Grapple.${key}`, data) : game.i18n.localize(`WWN.Grapple.${key}`));
const isPc = actor => actor.type === "character";
/** Say why something can't be done, and do nothing. */
const refuse = text => {
  ui.notifications.warn(text);
  return null;
};
const actorOf = uuid => (uuid ? fromUuid(uuid) : null);

/* ---------- Who holds whom ---------- */

const holdsWithRole = (actor, role) => (actor?.effects ?? [])
  .filter(e => e.getFlag(SYSTEM, "grapple")?.role === role)
  .map(e => ({ effect: e, ...e.getFlag(SYSTEM, "grapple") }));

/** The holds on a creature: {effect, partner, size} for each foe grappling it. */
export const heldBy = actor => holdsWithRole(actor, "held");

/** The hold a creature has on someone else, or null. */
export const holding = actor => holdsWithRole(actor, "holder")[0] ?? null;

/** Whether an actor can take a grappling action now: "held" ones need to be grappled, "holder" ones to be grappling. */
export const grappleAllows = (actor, when) => !when || holdsWithRole(actor, when).length > 0;

async function startHold(attacker, defender, size) {
  const effect = (actor, partner, role) => actor.createEmbeddedDocuments("ActiveEffect", [{
    name: T(role, { name: partner.name }), img: HOLD_IMG, statuses: role === "held" ? ["grappled"] : [], origin: attacker.uuid,
    flags: { [SYSTEM]: { grapple: { role, partner: partner.uuid, size } } }
  }]);
  await effect(defender, attacker, "held");
  await effect(attacker, defender, "holder");
}

/** End one foe's hold. Deleting the held creature's half takes the other with it. */
async function endHold(attackerUuid, defender) {
  const ids = heldBy(defender).filter(h => h.partner === attackerUuid).map(h => h.effect.id);
  if (ids.length) await defender.deleteEmbeddedDocuments("ActiveEffect", ids);
}

/* ---------- Starting ---------- */

/** The attack that starts a shove or a grapple, against one targeted foe. */
export async function startManeuver(actor, kind, { weapon = null, hitMod = 0 } = {}) {
  if (game.user.targets.size !== 1) return refuse(T("oneTarget"));
  if (kind === "grapple" && holding(actor)) return refuse(T("oneHold", { name: actor.name }));
  const label = game.i18n.localize(`WWN.Combat.${kind}.name`);
  const note = `${label} · ${T("noDamage")}`;
  if (actor.type === "npc") {
    return rollAttack({
      actor, label: `${actor.name}: ${label}`, note: T("noDamage"), hitBonus: actor.system.attackBonus + hitMod, damageFormula: "0", noDamage: true, maneuver: kind
    });
  }
  // A shove may use any melee weapon; a grapple needs bare hands.
  const armed = kind === "shove" && weapon && !isRangedWeapon(weapon.system) ? weapon : await unarmedWeapon(actor);
  return armed ? actor.rollAttack(armed.id, { noDamage: true, maneuver: kind, note, hitMod }) : null;
}

const select = (name, label, options) => `<label>${label} <select name="${name}">${
  Object.entries(options).map(([value, text]) => `<option value="${value}">${text}</option>`).join("")}</select></label>`;

const SIZES = () => Object.fromEntries(Object.keys(SIZE_PENALTY).map(k => [k, T(`size.${k}`)]));

async function ask(title, fields) {
  return foundry.applications.api.DialogV2.prompt({
    window: { title }, content: `<div class="wwn-auto wwn-dialog">${fields.join("")}</div>`, rejectClose: false,
    ok: {
      label: game.i18n.localize("WWN.Grapple.roll"),
      callback: (event, button) => Object.fromEntries([...button.form.querySelectorAll("select")].map(s => [s.name, s.value]))
    }
  });
}

/** The opposed check after a shove or grapple has hit. */
export async function contestManeuver(message, index) {
  const data = message.getFlag(SYSTEM, "attack");
  const target = data?.targets[index];
  if (!data?.maneuver || !target?.hit || target.contested) return null;
  const attacker = await actorOf(data.actorUuid);
  const defender = await actorOf(target.actorUuid);
  if (!attacker || !defender) return null;
  const shove = data.maneuver === "shove";
  if (!shove && holding(attacker)) return refuse(T("oneHold", { name: attacker.name }));
  const title = game.i18n.localize(`WWN.Combat.${data.maneuver}.name`);
  const answer = await ask(title, [
    select("size", T("sizeLabel"), SIZES()),
    ...(shove ? [select("result", T("ifWon"), { prone: T("result.prone"), back: T("result.back") })] : [])
  ]);
  if (!answer) return null;
  const skills = shove ? ["punch", "exert"] : ["punch"];
  const a = await rollSide(attacker, bestPair(attacker, ["str"], skills), SIZE_PENALTY[answer.size]);
  const d = await rollSide(defender, bestPair(defender, ["str"], skills));
  const won = beats(a.total, d.total, { pc: isPc(attacker), otherPc: isPc(defender) });
  const names = { attacker: attacker.name, defender: defender.name };
  return postContest({
    actor: attacker, label: title, sides: [a, d], holds: !shove && won,
    lines: [T(shove ? (won ? `shoved.${answer.result}` : "shoveFailed") : (won ? "grappled" : "grappleFailed"), names)],
    data: {
      kind: data.maneuver, attacker: attacker.uuid, defender: defender.uuid, won, size: answer.size, result: answer.result ?? null,
      attackMessage: message.id, attackTarget: index
    }
  });
}

/* ---------- While it lasts ---------- */

/** The held creature spends its Main Action on one check, compared with every foe holding it. */
export async function breakFree(defender) {
  const foes = [];
  for (const hold of heldBy(defender)) {
    const actor = await actorOf(hold.partner);
    if (actor) foes.push({ actor, size: hold.size });
  }
  if (!foes.length) return refuse(T("notHeld", { name: defender.name }));
  const own = await rollSide(defender, bestPair(defender, ["str"], ["punch"]));
  const sides = [own];
  const freed = [];
  const lines = [];
  for (const { actor, size } of foes) {
    const side = await rollSide(actor, bestPair(actor, ["str"], ["punch"]), SIZE_PENALTY[size] ?? 0);
    sides.push(side);
    const free = beats(own.total, side.total, { pc: isPc(defender), otherPc: isPc(actor) });
    if (free) freed.push(actor.uuid);
    lines.push(T(free ? "freed" : "stillHeld", { attacker: actor.name, defender: defender.name }));
  }
  return postContest({
    actor: defender, label: game.i18n.localize("WWN.Combat.breakFree.name"), sides, lines,
    data: { kind: "breakFree", defender: defender.uuid, freed, won: freed.length === foes.length }
  });
}

/** The grappler spends a Main Action to drag or throw the one they hold. Losing the check lets them go. */
export async function moveHeld(attacker) {
  const hold = holding(attacker);
  const defender = hold && await actorOf(hold.partner);
  if (!defender) return refuse(T("notHolding", { name: attacker.name }));
  const title = game.i18n.localize("WWN.Combat.moveHeld.name");
  const answer = await ask(title, [select("result", T("ifWon"), { drag: T("result.drag"), throw: T("result.throw") })]);
  if (!answer) return null;
  const a = await rollSide(attacker, bestPair(attacker, ["str"], ["punch"]), SIZE_PENALTY[hold.size] ?? 0);
  const d = await rollSide(defender, bestPair(defender, ["str"], ["punch"]));
  const won = beats(a.total, d.total, { pc: isPc(attacker), otherPc: isPc(defender) });
  return postContest({
    actor: attacker, label: title, sides: [a, d],
    lines: [T(won ? `moved.${answer.result}` : "freed", { attacker: attacker.name, defender: defender.name })],
    data: { kind: "moveHeld", attacker: attacker.uuid, defender: defender.uuid, won, result: answer.result }
  });
}

/** Let go. The notice carries it to the GM's client, which can change both creatures. */
export async function release(attacker) {
  const hold = holding(attacker);
  const defender = hold && await actorOf(hold.partner);
  if (!defender) return refuse(T("notHolding", { name: attacker.name }));
  return postNotice({
    actor: attacker, label: game.i18n.localize("WWN.Combat.release.name"),
    lines: [foundry.utils.escapeHTML(T("released", { attacker: attacker.name, defender: defender.name }))],
    flags: { contest: { kind: "release", attacker: attacker.uuid, defender: defender.uuid } }
  });
}

/** Carry out what a card says happened. Runs on the active GM's client. */
export async function settleContest(contest) {
  const attacker = await actorOf(contest.attacker);
  const defender = await actorOf(contest.defender);
  if (contest.attackMessage) await markContested(game.messages.get(contest.attackMessage), contest.attackTarget);
  if (!defender) return;
  switch (contest.kind) {
    case "shove":
      if (contest.won && contest.result === "prone") await setCondition(defender, "prone", true);
      return;
    case "grapple":
      if (contest.won && attacker && !holding(attacker)) await startHold(attacker, defender, contest.size);
      return;
    case "breakFree":
      for (const uuid of contest.freed) await endHold(uuid, defender);
      return;
    case "moveHeld":
      // Someone thrown is out of reach, so the hold ends.
      if (contest.won && contest.result === "throw") await setCondition(defender, "prone", true);
      if (!contest.won || contest.result === "throw") await endHold(contest.attacker, defender);
      return;
    case "release":
      return endHold(contest.attacker, defender);
  }
}

/** The end of a round: everyone still grappled takes an unarmed attack's damage from each foe holding them. */
export async function grappleDamage(combat) {
  for (const defender of new Set(combat.combatants.map(c => c.actor))) {
    for (const { partner } of heldBy(defender)) {
      const attacker = await actorOf(partner);
      const over = [attacker, defender].some(a => !a || a.system.hp?.value <= 0 || DOWN.some(s => a.statuses.has(s)));
      if (over) {
        await endHold(partner, defender);
        continue;
      }
      await postSpellCard(attacker, {
        name: game.i18n.localize("WWN.Combat.grapple.name"), img: HOLD_IMG, uuid: attacker.uuid,
        system: { damage: unarmedDamage(attacker), save: "", onSave: "none", mundane: true, description: "" }
      }, [foundry.utils.escapeHTML(T("roundDamage", { attacker: attacker.name, defender: defender.name }))], {
        noBonus: true, targets: [{ tokenUuid: null, name: defender.name, actor: defender }], hook: "wwn.hazard"
      });
    }
  }
}

/** What each button and combat action does. */
export const HOLD_ACTIONS = { breakFree, moveHeld, release };

export function registerGrappling() {
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const attack = message.getFlag(SYSTEM, "attack");
    if (attack?.maneuver) {
      const mine = game.user.isGM || !!fromUuidSync(attack.actorUuid)?.isOwner;
      html.querySelectorAll("[data-wwn-contest]").forEach(button => {
        if (!mine) return button.remove();
        button.addEventListener("click", async event => {
          event.preventDefault();
          button.disabled = true;
          if (!await contestManeuver(message, Number(button.dataset.wwnContest))) button.disabled = false;
        });
      });
    }
    const contest = message.getFlag(SYSTEM, "contest");
    html.querySelectorAll("[data-wwn-hold]").forEach(button => {
      const id = button.dataset.wwnHold;
      const uuid = id === "breakFree" ? contest?.defender : contest?.attacker;
      const actor = uuid ? fromUuidSync(uuid) : null;
      if (!actor?.isOwner) return button.remove();
      button.addEventListener("click", event => {
        event.preventDefault();
        return HOLD_ACTIONS[id](actor);
      });
    });
  });
  // The active GM's client changes both creatures, so players need no rights over their foes.
  Hooks.on("createChatMessage", message => {
    const contest = message.getFlag(SYSTEM, "contest");
    if (contest && isLeadGM()) settleContest(contest);
  });
  // Taking either half of a hold away by hand ends the other.
  Hooks.on("deleteActiveEffect", async effect => {
    const hold = effect.getFlag(SYSTEM, "grapple");
    if (!hold || !isLeadGM()) return;
    const partner = await actorOf(hold.partner);
    const other = hold.role === "held" ? "holder" : "held";
    const ids = holdsWithRole(partner, other).filter(h => h.partner === effect.parent?.uuid).map(h => h.effect.id);
    if (ids.length) await partner.deleteEmbeddedDocuments("ActiveEffect", ids);
  });
  Hooks.on("updateCombat", (combat, change, options) => {
    if (!isLeadGM() || !(change.round > 1) || options?.direction === -1) return;
    grappleDamage(combat);
  });
}
