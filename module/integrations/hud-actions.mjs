/**
 * What the token HUD offers for WWN actors and what each button does. Kept
 * apart from the Token Action HUD classes, which only exist once that module loads.
 */
import { ACTION_TYPES, COMBAT_ACTIONS, COMBAT_ICONS, actionsFor, runCombatAction } from "../combat/actions.mjs";
import { isRangedWeapon } from "../rules/attack.mjs";
import { canDualWield, hasTrait } from "../rules/foci.mjs";
import { rollReaction } from "../combat/reaction.mjs";

const t = key => game.i18n.localize(key);
const signed = n => (n < 0 ? `−${-n}` : `+${n}`);
const PHYSICAL = ["weapon", "armor", "gear"];
/** Combat actions that swing or shoot a weapon, so may need to ask which. */
const WEAPON_RUNS = ["attack", "swarm", "charge", "execution", "shove"];

/** Combat actions that creatures have buttons for too. */
const CREATURE_RUNS = ["shove", "grapple", "hold"];

/** Tabs across the HUD and the groups in each. "token" is Token Action HUD's own group. */
export const HUD_LAYOUT = [
  { id: "attacks", name: "WWN.Section.attacks", groups: ["weapons"] },
  { id: "actions", name: "WWN.Tab.combat", groups: ACTION_TYPES.map(type => `actions-${type}`) },
  { id: "magic", name: "WWN.Tab.magic", groups: ["spells", "arts", "effort"] },
  { id: "checks", name: "WWN.NPC.checks", groups: ["saves", "skills", "reactions"] },
  { id: "inventory", name: "WWN.Tab.inventory", groups: ["readied", "stowed"] },
  { id: "features", name: "WWN.Section.abilities", groups: ["foci", "abilities"] },
  { id: "effects", name: "WWN.Tab.effects", groups: ["effects", "conditions"] },
  { id: "utility", name: "WWN.Hud.utility", groups: ["token", "rest"] }
];

export const HUD_GROUPS = {
  weapons: "WWN.Section.attacks",
  ...Object.fromEntries(ACTION_TYPES.map(type => [`actions-${type}`, `WWN.Combat.type.${type}`])),
  spells: "WWN.Section.spells",
  arts: "WWN.Section.arts",
  effort: "WWN.Effort.label",
  saves: "WWN.Hud.saves",
  skills: "WWN.Section.skills",
  reactions: "WWN.Hud.creature",
  readied: "WWN.Location.readied",
  stowed: "WWN.Location.stowed",
  foci: "WWN.Section.foci",
  abilities: "WWN.Section.abilities",
  effects: "WWN.Tab.effects",
  conditions: "WWN.Hud.conditions",
  token: "WWN.Hud.token",
  rest: "WWN.Hud.rest"
};

function button(actionType, actionId, name, extra = {}) {
  return { id: `${actionType}-${actionId}`, name, listName: name, ...extra, system: { actionType, actionId } };
}

const toggle = on => (on ? "toggle active" : "toggle");
const bySort = (a, b) => (a.sort || 0) - (b.sort || 0);

/** Buttons for one actor, by group id. */
export function actorActions(actor) {
  const items = [...actor.items].sort(bySort);
  const ofType = (...types) => items.filter(i => types.includes(i.type));
  const itemButton = (type, item, extra) => button(type, item.id, item.name, { img: item.img, ...extra });
  const common = { ...conditionActions([actor]), effects: effectActions(actor) };
  return actor.type === "npc"
    ? { ...npcActions(actor, ofType, itemButton), ...common }
    : { ...characterActions(actor, ofType, itemButton), ...common };
}

function characterActions(actor, ofType, itemButton) {
  const sys = actor.system;
  const physical = location => ofType(...PHYSICAL).filter(i => i.system.location === location);
  const carried = location => physical(location).map(i => itemButton("carry", i, {
    cssClass: toggle(location === "readied"),
    info1: { text: i.system.quantity > 1 ? `×${i.system.quantity}` : "" }
  }));
  const actions = {
    weapons: physical("readied").filter(i => i.type === "weapon").map(w => {
      const { hit } = actor.attackParts(w);
      return itemButton("weapon", w, { info1: { text: signed(hit), title: t("WWN.AttackBonus") }, info2: { text: w.system.damage } });
    }),
    spells: ofType("spell").filter(s => s.system.prepared).map(s => itemButton("spell", s, {
      info1: { text: String(s.system.level), title: game.i18n.format("WWN.Spell.levelN", { level: s.system.level }) }
    })),
    arts: ofType("art").map(a => itemButton("art", a)),
    effort: sys.effort?.indefinite > 0
      ? [button("utility", "reclaimEffort", t("WWN.Hud.reclaim"), { info1: { text: String(sys.effort.indefinite) }, tooltip: t("WWN.Effort.reclaim") })]
      : [],
    saves: Object.entries(CONFIG.WWN.saves).map(([key, label]) =>
      button("save", key, t(label), { info1: { text: `${sys.saves?.[key]}+` } })),
    skills: ofType("skill").map(s => itemButton("skill", s, { info1: { text: String(s.system.level) } })),
    readied: carried("readied"),
    stowed: carried("stowed"),
    foci: ofType("focus").map(i => itemButton("view", i)),
    abilities: ofType("feature").map(i => itemButton("view", i)),
    rest: restActions()
  };
  // Spells have their own tab, so the "cast a spell" action isn't repeated here.
  for (const type of ACTION_TYPES) {
    actions[`actions-${type}`] = actionsFor(actor, type).filter(a => a.run !== "magic").map(combatButton);
  }
  return actions;
}

const combatButton = a => button("combat", a.id, t(`WWN.Combat.${a.id}.name`), { img: COMBAT_ICONS[a.id], tooltip: t(`WWN.Combat.${a.id}.desc`) });

function npcActions(actor, ofType, itemButton) {
  const sys = actor.system;
  const weapons = ofType("weapon");
  const attacks = weapons.map(w => itemButton("weapon", w, {
    info1: { text: signed(sys.attackBonus), title: t("WWN.AttackBonus") }, info2: { text: w.system.damage }
  }));
  // Same rule as the sheet: a stat line that only says "use the weapon" is dropped when there are weapons.
  // No attacks means no attack line.
  if (sys.attacks !== 0 && !(weapons.length && /wpn/i.test(String(sys.damage)))) {
    attacks.unshift(button("weapon", "", t("WWN.NPC.statAttack"), {
      id: "weapon-statline", img: "icons/svg/combat.svg",
      info1: { text: signed(sys.attackBonus), title: t("WWN.AttackBonus") }, info2: { text: sys.damage }
    }));
  }
  const grappling = type => actionsFor(actor, type).filter(a => CREATURE_RUNS.includes(a.run)).map(combatButton);
  return {
    weapons: attacks,
    "actions-main": grappling("main"),
    "actions-onTurn": grappling("onTurn"),
    saves: [button("save", "save", t("WWN.Save.label"), { info1: { text: `${sys.save}+` } })],
    skills: [button("utility", "npcSkill", t("WWN.NPC.skill"), { info1: { text: signed(sys.skill) } })],
    reactions: creatureChecks([actor]),
    abilities: ofType("feature", "art", "spell", "focus").map(i => itemButton("view", i))
  };
}

/** Morale, Instinct and reaction rolls. A single creature shows its scores to whoever controls it. */
function creatureChecks(actors) {
  const [only] = actors.length === 1 ? actors : [];
  const list = ["morale", "instinct"].map(key =>
    button("utility", key, t(`WWN.NPC.${key}`), { info1: { text: only ? String(only.system[key]) : "" } }));
  if (game.user.isGM) {
    list.push(button("utility", "reaction", t("WWN.Reaction.title"), {
      icon1: '<i class="fa-solid fa-comments"></i>', tooltip: t("WWN.Reaction.button")
    }));
  }
  return list;
}

function restActions() {
  return [button("utility", "endScene", t("WWN.Rest.endScene")), button("utility", "rest", t("WWN.Rest.night"))];
}

function effectActions(actor) {
  return [...actor.allApplicableEffects()].map(e => button("effect", e.uuid, e.name, { img: e.img, cssClass: toggle(!e.disabled) }));
}

/** Status toggles, lit when every selected actor has the status. */
function conditionActions(actors) {
  const conditions = Object.entries(CONFIG.statusEffects ?? {}).map(([key, s]) => ({ ...s, id: s.id ?? key }))
    .filter(s => s.hud !== false && (!s.hud?.actorTypes || actors.every(a => s.hud.actorTypes.includes(a.type))))
    .map(s => button("condition", s.id, t(s.name ?? s.id), { img: s.img, cssClass: toggle(actors.every(a => a.statuses.has(s.id))) }));
  return { conditions };
}

/** Buttons when several tokens are selected: only what makes sense for all of them. */
export function groupActions(actors) {
  if (!actors.length) return {};
  const actions = conditionActions(actors);
  if (actors.every(a => a.type === "npc")) {
    actions.saves = [button("save", "save", t("WWN.Save.label"))];
    actions.reactions = creatureChecks(actors);
  } else if (actors.every(a => a.type === "character")) {
    actions.saves = Object.entries(CONFIG.WWN.saves).map(([key, label]) => button("save", key, t(label)));
    actions.rest = restActions();
  }
  return actions;
}

/** Counters shown beside group titles. */
export function groupCounters(actor) {
  const { casting, effort } = actor.system;
  const counters = {};
  if (casting) counters.spells = `${casting.left}/${casting.max}`;
  if (actor.type === "character" && effort?.max) counters.arts = `${effort.available}/${effort.max}`;
  return counters;
}

/** Buttons whose right click opens the item. */
export const ITEM_ACTIONS = ["weapon", "spell", "art", "skill", "carry", "view"];

/**
 * Run a HUD button for every actor it applies to.
 * @param {{actionType:string, actionId:string}} action
 * @param {Actor[]} actors
 * @param {Token[]} tokens
 */
export async function runHudAction({ actionType, actionId }, actors, tokens = []) {
  if (actionId === "reaction") return rollReaction(tokens);
  if (actionId === "rest" && !(await confirmRest())) return;
  // Decide once for the whole selection, so a mixed group ends up the same.
  const activate = actionType === "condition" ? !actors.every(a => a.statuses.has(actionId)) : null;
  for (const actor of actors) await runForActor(actor, actionType, actionId, activate);
}

async function runForActor(actor, actionType, actionId, activate) {
  const item = ITEM_ACTIONS.includes(actionType) ? actor.items.get(actionId) : null;
  switch (actionType) {
    case "weapon": return actor.type === "npc" ? actor.rollNpcAttack(actionId || undefined) : actor.rollAttack(actionId);
    case "combat": return runCombat(actor, actionId);
    case "spell": return actor.castSpell(actionId);
    case "art": return actor.useArt(actionId);
    case "save": return actor.rollSave(actionId);
    case "skill": return actor.rollSkill(actionId);
    case "carry": return item?.update({ "system.location": item.system.location === "readied" ? "stowed" : "readied" });
    case "view": return item?.sheet.render(true);
    case "condition": return actor.toggleStatusEffect(actionId, { active: activate });
    case "effect": {
      const effect = await fromUuid(actionId);
      return effect?.update({ disabled: !effect.disabled });
    }
    case "utility": return runUtility(actor, actionId);
  }
}

function runUtility(actor, id) {
  switch (id) {
    case "npcSkill": return actor.rollNpcSkill();
    case "morale": return actor.rollMorale();
    case "instinct": return actor.rollInstinct();
    case "reclaimEffort": return actor.reclaimEffort();
    case "endScene": return actor.endScene();
    case "rest": return actor.rest();
  }
}

async function runCombat(actor, id) {
  const action = COMBAT_ACTIONS.find(a => a.id === id);
  if (!action) return;
  if (actor.type === "npc" || !WEAPON_RUNS.includes(action.run)) return runCombatAction(actor, id);
  const weapons = actor.items.filter(i => i.type === "weapon" && i.system.location === "readied");
  // A foe in reach hinders anything shot or thrown.
  const shoots = action.ranged || (["snap", "swarm", "charge"].includes(id) && weapons.some(w => isRangedWeapon(w.system) || hasTrait(w, "T")));
  if (!weapons.length || (weapons.length === 1 && !shoots)) {
    return runCombatAction(actor, id, { weapon: weapons[0] ?? null });
  }
  const choice = await promptWeapon(weapons, action, shoots);
  if (choice) return runCombatAction(actor, id, choice);
}

/** Ask which Readied weapon to use, whether there is one in each hand and, for a ranged attack, whether an enemy is in melee. */
function promptWeapon(weapons, action, shoots) {
  const pair = action.run !== "execution" && weapons.filter(w => canDualWield(1, w)).length > 1;
  const options = weapons.map(w => `<option value="${w.id}">${Handlebars.escapeExpression(w.name)}</option>`).join("");
  return foundry.applications.api.DialogV2.prompt({
    window: { title: t(`WWN.Combat.${action.id}.name`) },
    content: `<div class="wwn-auto wwn-dialog">
      <label>${t("TYPES.Item.weapon")} <select name="weapon">${options}</select></label>
      ${shoots ? `<label>${t("WWN.Hud.inMelee")} <input type="checkbox" name="inMelee"></label>` : ""}
      ${pair ? `<label>${t("WWN.Combat.dualWield")} <input type="checkbox" name="dualWield"></label>` : ""}
    </div>`,
    rejectClose: false,
    ok: {
      label: t("WWN.Check.roll"),
      callback: (event, dialogButton) => {
        const { weapon, inMelee, dualWield } = dialogButton.form.elements;
        return { weapon: weapons.find(w => w.id === weapon.value), inMelee: !!inMelee?.checked, dualWield: !!dualWield?.checked };
      }
    }
  });
}

function confirmRest() {
  return foundry.applications.api.DialogV2.confirm({
    window: { title: t("WWN.Rest.night") },
    content: `<div class="wwn-auto wwn-dialog"><p>${t("WWN.Rest.confirm")}</p></div>`,
    rejectClose: false
  });
}
