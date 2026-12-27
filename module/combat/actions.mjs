/**
 * Common combat actions (WWN core rules, "Common Combat Actions"): the list
 * shown on the character sheet's Combat tab and what each one does.
 */
import { postNotice } from "./check-card.mjs";
import { isLeadGM } from "../lead-window.mjs";
import { isRangedWeapon, TOTAL_DEFENSE } from "../rules/attack.mjs";
import { effectiveSkill } from "../rules/effects.mjs";
import { canDualWield, executionAdjustments, hasTrait, meleeRangePenalty, screenAdjustments } from "../rules/foci.mjs";
import { tendAlly } from "../character/healing.mjs";
import { HOLD_ACTIONS, grappleAllows, startManeuver } from "./grapple.mjs";
import { isUntrained } from "../character/untrained.mjs";

const SYSTEM = "wwn-auto";

/** Action types in the order the tab lists them. */
export const ACTION_TYPES = ["main", "move", "instant", "onTurn", "special"];

/**
 * Every action: its type, and how it is automated.
 * attack: rolls the chosen weapon with modifiers; effect: adds a short-lived
 * Active Effect; status: toggles a token status; notice: posts the action to chat.
 * when: only offered to someone "held" in a grapple, or the "holder" of one.
 */
export const COMBAT_ACTIONS = [
  { id: "melee", type: "main", run: "attack", melee: true },
  { id: "ranged", type: "main", run: "attack", ranged: true },
  { id: "snap", type: "instant", run: "attack", hitMod: -4 },
  { id: "swarm", type: "main", run: "swarm" },
  { id: "charge", type: "special", run: "charge" },
  { id: "execution", type: "main", run: "execution" },
  { id: "shatter", type: "main", run: "attack", hitMod: 0, noDamage: true, note: "WWN.Combat.shatter.note" },
  { id: "shove", type: "main", run: "shove" },
  { id: "grapple", type: "main", run: "grapple" },
  { id: "moveHeld", type: "main", run: "hold", when: "holder" },
  { id: "breakFree", type: "main", run: "hold", when: "held" },
  { id: "tend", type: "special", run: "tend" },
  { id: "castSpell", type: "main", run: "magic" },
  { id: "totalDefense", type: "instant", run: "totalDefense" },
  { id: "screen", type: "move", run: "screen" },
  { id: "withdraw", type: "main", run: "notice" },
  { id: "run", type: "move", run: "notice" },
  { id: "useSkill", type: "main", run: "notice" },
  { id: "readyStow", type: "main", run: "notice" },
  { id: "reload", type: "main", run: "notice" },
  { id: "drop", type: "instant", run: "notice" },
  { id: "pickUp", type: "move", run: "notice" },
  { id: "prone", type: "onTurn", run: "prone" },
  { id: "release", type: "onTurn", run: "hold", when: "holder" },
  { id: "standUp", type: "move", run: "standUp" },
  { id: "hold", type: "move", run: "notice" },
  { id: "delay", type: "onTurn", run: "notice" }
];

/** The actions an actor can take now, of one type. */
export const actionsFor = (actor, type) => COMBAT_ACTIONS.filter(a => a.type === type && grappleAllows(actor, a.when));

/** Core icons for the actions on the Combat tab and the token HUD. */
export const COMBAT_ICONS = {
  melee: "icons/svg/sword.svg", ranged: "icons/svg/target.svg", snap: "icons/svg/lightning.svg",
  swarm: "icons/svg/combat.svg", charge: "icons/svg/wingfoot.svg", execution: "icons/svg/skull.svg",
  shatter: "icons/svg/hazard.svg", tend: "icons/svg/heal.svg", castSpell: "icons/svg/book.svg", totalDefense: "icons/svg/shield.svg",
  screen: "icons/svg/shield.svg", withdraw: "icons/svg/door-exit.svg", run: "icons/svg/wingfoot.svg",
  useSkill: "icons/svg/dice-target.svg", readyStow: "icons/svg/item-bag.svg", reload: "icons/svg/upgrade.svg",
  drop: "icons/svg/falling.svg", pickUp: "icons/svg/item-bag.svg", prone: "icons/svg/falling.svg",
  standUp: "icons/svg/up.svg", shove: "icons/svg/thrust.svg", grapple: "icons/svg/trap.svg", moveHeld: "icons/svg/wingfoot.svg",
  breakFree: "icons/svg/unlocked.svg", release: "icons/svg/unlocked.svg", hold: "icons/svg/clockwork.svg", delay: "icons/svg/clockwork.svg"
};

/**
 * Swarm Attack bonus: +2 to hit and +1 damage for each other surviving attacker,
 * up to +6/+3.
 * @param {number} others
 */
export function swarmBonus(others) {
  const n = Math.max(0, Math.min(3, Math.floor(others)));
  return { hit: n * 2, damage: n };
}

/** Effects that end at the start of the actor's next turn or at the end of the round. */
export function registerCombatActionExpiry() {
  Hooks.on("updateCombat", async (combat, change) => {
    if (!isLeadGM()) return;
    if (!("turn" in change) && !("round" in change)) return;
    const expired = [];
    for (const c of combat.combatants) {
      const actor = c.actor;
      if (!actor) continue;
      for (const effect of actor.effects) {
        const when = effect.getFlag(SYSTEM, "expires");
        if (when === "endOfRound" && "round" in change) expired.push(effect);
        else if (when === "nextTurn" && c.id === combat.combatant?.id) expired.push(effect);
      }
    }
    // Core may already have expired an effect with a one-round duration; skip any that are gone.
    for (const effect of expired) {
      if (!effect.parent?.effects.has(effect.id)) continue;
      try {
        await effect.delete();
      } catch (err) {
        if (effect.parent?.effects.has(effect.id)) console.warn("wwn-auto | could not expire effect", err);
      }
    }
  });
}

async function addEffect(actor, { name, img, changes = [], statuses = [], expires }) {
  return actor.createEmbeddedDocuments("ActiveEffect", [{
    name, img, statuses,
    system: { changes },
    origin: actor.uuid,
    duration: { value: 1, units: "rounds" },
    flags: { [SYSTEM]: { expires } }
  }]);
}

function addAc(value) {
  return { key: "system.bonuses.ac", type: "add", value };
}

/** Ask how many other attackers are swarming the target. */
async function promptSwarm() {
  const options = [0, 1, 2, 3].map(n => `<option value="${n}">${n}</option>`).join("");
  return foundry.applications.api.DialogV2.prompt({
    window: { title: game.i18n.localize("WWN.Combat.swarm.name") },
    content: `<div class="wwn-auto wwn-dialog"><p class="hint">${game.i18n.localize("WWN.Combat.swarm.prompt")}</p>
      <label>${game.i18n.localize("WWN.Combat.swarm.others")} <select name="others">${options}</select></label></div>`,
    ok: { callback: (event, button) => Number(button.form.elements.others.value) },
    rejectClose: false
  });
}

/** Whether a weapon can be thrown as well as used in the hand. */
const canThrow = weapon => !isRangedWeapon(weapon.system) && hasTrait(weapon, "T");

/** Ask whether a throwable weapon is thrown. True, false, or null when cancelled. */
async function promptThrow(weapon) {
  const answer = await foundry.applications.api.DialogV2.prompt({
    window: { title: weapon.name },
    content: `<div class="wwn-auto wwn-dialog"><label>${game.i18n.localize("WWN.Combat.how")} <select name="how">
      <option value="melee">${game.i18n.localize("WWN.Combat.melee.name")}</option>
      <option value="thrown">${game.i18n.localize("WWN.Combat.thrown")}</option></select></label></div>`,
    ok: { callback: (event, button) => button.form.elements.how.value },
    rejectClose: false
  });
  return answer ? answer === "thrown" : null;
}

/** A character's level in a skill, -1 when they lack it. */
function skillLevel(actor, name) {
  const skill = actor.items.find(i => i.type === "skill" && i.name.toLowerCase() === name);
  return effectiveSkill(actor.system.rules, name, skill?.system.level ?? -1);
}

/**
 * How an attack action is made: thrown or not, the penalty for shooting with a
 * foe in reach, and dual wielding. Null when it can't be made or was cancelled.
 */
async function attackMode(actor, weapon, action, { inMelee, dualWield }) {
  const shoots = isRangedWeapon(weapon.system);
  let thrown = !!action.ranged && !shoots;
  if (["snap", "swarm", "charge"].includes(action.id) && canThrow(weapon)) thrown = await promptThrow(weapon);
  if (thrown === null) return null;
  const notes = [];
  let hitMod = 0;
  if (inMelee) {
    const hurled = thrown || (shoots && hasTrait(weapon, "T"));
    const penalty = meleeRangePenalty(actor.system.foci, {
      ranged: shoots && !hurled, thrown: hurled, twoHanded: hasTrait(weapon, "2H"), small: hasTrait(weapon, "S")
    });
    if (penalty === null) {
      ui.notifications.warn(game.i18n.format("WWN.Combat.tooClose", { weapon: weapon.name }));
      return null;
    }
    hitMod = penalty;
    if (penalty) notes.push(game.i18n.localize("WWN.Combat.inMeleePenalty"));
  }
  const dual = !!dualWield && canDualWield(skillLevel(actor, "stab"), weapon);
  if (dual) notes.push(game.i18n.localize("WWN.Combat.dualWieldNote"));
  else if (dualWield) ui.notifications.warn(game.i18n.localize("WWN.Combat.dualWieldNeeds"));
  return { ranged: thrown, hitMod, notes, dualWield: dual };
}

/**
 * Run a combat action for a character.
 * @param {Actor} actor
 * @param {string} id               action id
 * @param {object} opts
 * @param {Item|null} opts.weapon   the weapon chosen on the Combat tab
 * @param {boolean} opts.inMelee    a melee enemy is adjacent (hinders ranged and thrown attacks)
 * @param {boolean} opts.dualWield  a weapon in each hand
 * @param {Function} [opts.showMagic]
 */
export async function runCombatAction(actor, id, { weapon = null, inMelee = false, dualWield = false, showMagic } = {}) {
  const action = COMBAT_ACTIONS.find(a => a.id === id);
  if (!action) return null;
  const name = game.i18n.localize(`WWN.Combat.${id}.name`);
  const needWeapon = () => {
    if (weapon) return true;
    ui.notifications.warn(game.i18n.localize("WWN.Combat.noWeapon"));
    return false;
  };
  switch (action.run) {
    case "attack": {
      if (!needWeapon()) return null;
      const mode = await attackMode(actor, weapon, action, { inMelee, dualWield });
      if (!mode) return null;
      const notes = [name, ...mode.notes];
      if (action.note) notes.push(game.i18n.localize(action.note));
      return actor.rollAttack(weapon.id, {
        hitMod: (action.hitMod ?? 0) + mode.hitMod, note: notes.join(" · "), ranged: mode.ranged, dualWield: mode.dualWield,
        noDamage: !!action.noDamage
      });
    }
    case "swarm": {
      if (!needWeapon()) return null;
      const mode = await attackMode(actor, weapon, action, { inMelee, dualWield });
      if (!mode) return null;
      const others = await promptSwarm();
      if (others === null || others === undefined) return null;
      const bonus = swarmBonus(others);
      return actor.rollAttack(weapon.id, {
        hitMod: bonus.hit + mode.hitMod, damageBonus: bonus.damage, swarm: true, capDamage: true, ranged: mode.ranged, dualWield: mode.dualWield,
        note: [game.i18n.format("WWN.Combat.swarm.note", { hit: bonus.hit, damage: bonus.damage }), ...mode.notes].join(" · ")
      });
    }
    case "charge": {
      if (!needWeapon()) return null;
      const mode = await attackMode(actor, weapon, action, { inMelee, dualWield });
      if (!mode) return null;
      await addEffect(actor, {
        name, img: "icons/svg/wingfoot.svg", changes: [addAc(-2)], expires: "endOfRound"
      });
      return actor.rollAttack(weapon.id, {
        hitMod: 2 + mode.hitMod, ranged: mode.ranged, dualWield: mode.dualWield,
        note: [game.i18n.localize("WWN.Combat.charge.note"), ...mode.notes].join(" · ")
      });
    }
    case "execution": {
      if (!needWeapon()) return null;
      // Sniper's Eye covers bows, hurlants and thrown weapons.
      const thrown = canThrow(weapon) ? await promptThrow(weapon) : false;
      if (thrown === null) return null;
      const ranged = thrown || isRangedWeapon(weapon.system);
      const check = thrown ? "shoot" : weapon.system.skill;
      const skill = actor.items.find(i => i.type === "skill" && i.name.toLowerCase() === check) ?? actor.items.find(isUntrained);
      const level = Math.max(0, skillLevel(actor, weapon.system.skill), thrown ? skillLevel(actor, "shoot") : 0);
      // Precisely Murderous: -1 more on the save, and double damage even if it succeeds (p.37).
      const murderous = hasTrait(weapon, "PM");
      const foci = actor.system.foci ?? {};
      const sniper = executionAdjustments(foci, ranged);
      const lines = [
        game.i18n.localize(sniper.autoHit ? "WWN.Combat.execution.sure" : ranged ? "WWN.Combat.execution.ranged" : "WWN.Combat.execution.melee"),
        game.i18n.format(sniper.doubleOnSave || murderous ? "WWN.Combat.execution.saveDouble" : "WWN.Combat.execution.save", { penalty: level + sniper.savePenalty + (murderous ? 1 : 0) })
      ];
      if ((foci.assassin ?? 0) >= 2) lines.push(game.i18n.localize("WWN.Combat.execution.assassin"));
      await postNotice({ actor, label: `${name}: ${weapon.name}`, lines, hook: "wwn.combatAction", data: { action: id, item: weapon } });
      if (ranged && skill && !sniper.autoHit) return actor.rollSkill(skill.id, { dice: sniper.dice });
      return null;
    }
    case "screen": {
      // Valiant Defender: +2 on the check, one more attacker, and at level 2 a sure first check and +2 AC.
      const defend = screenAdjustments(actor.system.foci ?? {});
      const lines = [game.i18n.localize("WWN.Combat.screen.note")];
      if (defend.checkBonus) lines.push(game.i18n.format("WWN.Combat.screen.valiant", { bonus: defend.checkBonus, more: defend.extraAttackers }));
      if (defend.firstSucceeds) lines.push(game.i18n.localize("WWN.Combat.screen.sure"));
      if (defend.ac) {
        await addEffect(actor, { name, img: "icons/svg/shield.svg", changes: [addAc(defend.ac)], expires: "nextTurn" });
        lines.push(game.i18n.format("WWN.Combat.screen.ac", { ac: defend.ac }));
      }
      return postNotice({ actor, label: name, lines, hook: "wwn.combatAction", data: { action: id, checkBonus: defend.checkBonus } });
    }
    case "totalDefense":
      await addEffect(actor, {
        name, img: "icons/svg/shield.svg", changes: [addAc(2)], statuses: [TOTAL_DEFENSE], expires: "nextTurn"
      });
      return postNotice({ actor, label: name, lines: [game.i18n.localize("WWN.Combat.totalDefense.note")], hook: "wwn.combatAction", data: { action: id } });
    case "prone":
      await actor.toggleStatusEffect("prone", { active: true });
      return postNotice({ actor, label: name, lines: [game.i18n.localize("WWN.Combat.prone.note")], hook: "wwn.combatAction", data: { action: id } });
    case "standUp":
      await actor.toggleStatusEffect("prone", { active: false });
      return postNotice({ actor, label: name, lines: [], hook: "wwn.combatAction", data: { action: id } });
    case "shove":
    case "grapple":
      return startManeuver(actor, id, { weapon });
    case "hold":
      return HOLD_ACTIONS[id](actor);
    case "tend":
      return tendAlly(actor);
    case "magic":
      return showMagic?.();
    default:
      return postNotice({
        actor, label: name, lines: [game.i18n.localize(`WWN.Combat.${id}.note`)],
        hook: "wwn.combatAction", data: { action: id }
      });
  }
}
