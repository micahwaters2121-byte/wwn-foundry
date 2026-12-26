/**
 * Heroic classes and Legates from the Deluxe edition, each behind a world
 * setting. The rules live in rules/heroic.mjs; this file holds the settings
 * and the actions the character sheet calls.
 */
import { postNotice } from "./combat/check-card.mjs";
import { postSpellCard } from "./combat/spell-card.mjs";
import { gatherItems } from "./builder/builder-app.mjs";
import {
  LEGATE_FREE_WRITS, LEGATE_START_EFFORT, LEGATE_START_PICKS, determinationFormula, frayCanHit, frayFormula,
  legateCost, validNoviceWrits, writInClass
} from "./rules/heroic.mjs";

const SYSTEM = "wwn-auto";
/** Compare names whatever the apostrophe ("Legate’s" in the book, "Legate's" typed). */
const same = (a, b) => String(a).replace(/’/g, "'").toLowerCase() === String(b).replace(/’/g, "'").toLowerCase();

export function registerHeroicSettings() {
  game.settings.register(SYSTEM, "heroicClasses", {
    name: "WWN.Settings.heroicClasses.name",
    hint: "WWN.Settings.heroicClasses.hint",
    scope: "world", config: true, type: Boolean, default: false, requiresReload: false
  });
  game.settings.register(SYSTEM, "legates", {
    name: "WWN.Settings.legates.name",
    hint: "WWN.Settings.legates.hint",
    scope: "world", config: true, type: Boolean, default: false, requiresReload: false
  });
}

/**
 * Unbroken (Heroic Warrior) and Die Hard 2: once a day, when brought to 0 HP, stay up at 1 HP.
 * Happens on its own; the card says so, and the sheet's Unbroken button covers hostile magic.
 */
const LAST_STANDS = [
  { flag: "dieHardUsed", has: sys => (sys.foci?.["die-hard"] ?? 0) >= 2, label: "WWN.Focus.dieHard", line: "WWN.Focus.dieHardHp" },
  { flag: "unbrokenUsed", has: sys => sys.heroic?.kind === "warrior", label: "WWN.Heroic.unbroken", line: "WWN.Heroic.unbrokenHp" }
];
// Marks updates this window made, so a GM with two windows open gets one notice, not two.
const CLIENT = Math.random().toString(36).slice(2);

export function registerUnbroken() {
  Hooks.on("preUpdateActor", (actor, change, options) => {
    const hp = foundry.utils.getProperty(change, "system.hp.value");
    if (hp === undefined || hp > 0 || !(actor.system.hp?.value > 0)) return;
    const stand = LAST_STANDS.find(s => s.has(actor.system) && !actor.getFlag(SYSTEM, s.flag));
    if (!stand) return;
    foundry.utils.setProperty(change, "system.hp.value", 1);
    foundry.utils.setProperty(change, `flags.${SYSTEM}.${stand.flag}`, true);
    Object.assign(options, { wwnUnbroken: CLIENT, wwnStand: stand.flag });
  });
  Hooks.on("updateActor", (actor, change, options, userId) => {
    if (options.wwnUnbroken !== CLIENT || userId !== game.user.id) return;
    const stand = LAST_STANDS.find(s => s.flag === options.wwnStand);
    postNotice({ actor, label: game.i18n.localize(stand.label), lines: [game.i18n.format(stand.line, { name: actor.name })] });
  });
}

/** Unbroken against hostile magic: negate the effect and drop to 1 HP. */
export async function heroicUnbroken(actor) {
  if (actor.getFlag(SYSTEM, "unbrokenUsed")) return ui.notifications.warn(game.i18n.localize("WWN.Heroic.unbrokenUsed"));
  await actor.update({ "system.hp.value": 1, [`flags.${SYSTEM}.unbrokenUsed`]: true });
  return postNotice({ actor, label: game.i18n.localize("WWN.Heroic.unbroken"), lines: [game.i18n.format("WWN.Heroic.unbrokenMagic", { name: actor.name })] });
}

export const legatesEnabled = () => game.settings.get(SYSTEM, "legates");

/** Archetypes of a character's classes (warrior, expert, mage). */
export function archetypesOf(actor) {
  return [...new Set(actor.items.filter(i => i.type === "class").map(i => i.system.archetype))];
}

/** Heroic Fray: roll its damage against the one targeted creature it may affect. */
export async function heroicFray(actor) {
  const kind = actor.system.heroic?.fray;
  if (!kind) {
    ui.notifications.warn(game.i18n.localize("WWN.Heroic.pickFray"));
    return null;
  }
  const level = actor.system.level;
  const targets = [...game.user.targets];
  if (targets.length > 1) {
    ui.notifications.warn(game.i18n.localize("WWN.Heroic.oneTarget"));
    return null;
  }
  const hd = targets[0]?.actor?.type === "npc" ? targets[0].actor.system.hd : null;
  if (targets.length && !frayCanHit(kind, hd, level)) {
    ui.notifications.warn(game.i18n.format("WWN.Heroic.frayTooStrong", { name: targets[0].name, level }));
    return null;
  }
  const label = game.i18n.localize(`WWN.Heroic.fray.${kind}`);
  const pseudo = {
    name: label, img: "icons/svg/sword.svg", uuid: actor.uuid,
    effects: { size: 0 },
    system: { damage: frayFormula(kind, level), save: "", onSave: "none", description: `<p>${game.i18n.localize(`WWN.Heroic.frayText.${kind}`)}</p>` }
  };
  return postSpellCard(actor, pseudo, [game.i18n.localize("WWN.Heroic.frayLine")], { noBonus: true });
}

/** Heroic Determination: once per scene, one System Strain heals 1d8 + level. */
export async function heroicDetermination(actor) {
  const sys = actor.system;
  if (sys.heroicDetermination && game.combat?.started) {
    ui.notifications.warn(game.i18n.localize("WWN.Heroic.determinationUsed"));
    return null;
  }
  if (sys.strain.value >= sys.strain.max) {
    ui.notifications.warn(game.i18n.localize("WWN.Heroic.noStrain"));
    return null;
  }
  const roll = await new Roll(determinationFormula(sys.level)).evaluate();
  const hp = Math.min(sys.hp.max, sys.hp.value + roll.total);
  await actor.update({
    "system.strain.value": sys.strain.value + 1,
    "system.hp.value": hp,
    "system.heroicDetermination": true
  });
  await roll.toMessage({ speaker: ChatMessage.getSpeaker({ actor }), flavor: game.i18n.localize("WWN.Heroic.determination") });
  return postNotice({
    actor, label: game.i18n.localize("WWN.Heroic.determination"),
    lines: [game.i18n.format("WWN.Heroic.determinationLine", { from: sys.hp.value, to: hp })]
  });
}

/** Every Writ (art items with a Writ category) in the world and compendiums. */
export async function gatherWrits() {
  return (await gatherItems("art")).filter(a => a.system?.category);
}

/** Make a character a novice Legate: two Effort, the two automatic Writs, and two Writ picks. */
export async function becomeLegate(actor) {
  if (!game.user.isGM) return null;
  const writs = await gatherWrits();
  const owned = actor.items.filter(i => i.type === "art").map(i => i.name);
  const free = [];
  for (const name of LEGATE_FREE_WRITS) {
    if (owned.some(o => same(o, name))) continue;
    const found = writs.find(w => same(w.name, name));
    if (found) free.push((await fromUuid(found.uuid)).toObject());
  }
  if (free.length) await actor.createEmbeddedDocuments("Item", free);
  await actor.update({
    "system.legate.active": true,
    "system.legate.effort": Math.max(actor.system.legate.effort, LEGATE_START_EFFORT),
    "system.legate.writPicks": LEGATE_START_PICKS
  });
  return postNotice({ actor, label: game.i18n.localize("WWN.Legate.become"), lines: [game.i18n.localize("WWN.Legate.becomeLine")] });
}

/**
 * Spend Legate XP (p.359): raise Legate Effort, gain two skill points, gain a
 * Focus level, or learn a Writ (free while novice picks remain).
 */
export async function legatePurchase(actor, purchase) {
  const legate = actor.system.legate;
  if (purchase === "writ") return pickWrit(actor);
  const cost = legateCost(purchase, { pool: legate.effort });
  if (legate.xp < cost) {
    ui.notifications.warn(game.i18n.format("WWN.Legate.notEnough", { cost }));
    return null;
  }
  const update = { "system.legate.xp": legate.xp - cost };
  if (purchase === "effort") update["system.legate.effort"] = legate.effort + 1;
  if (purchase === "skills") update["system.advancement.skillPoints"] = actor.system.advancement.skillPoints + 2;
  if (purchase === "focus") update["system.advancement.focusPicks"] = actor.system.advancement.focusPicks + 1;
  await actor.update(update);
  return postNotice({
    actor, label: game.i18n.localize("WWN.Legate.label"),
    lines: [game.i18n.format("WWN.Legate.bought", { what: game.i18n.localize(`WWN.Legate.buy.${purchase}`), cost })]
  });
}

/** Choose a Writ from a list; shows each one's cost (or free while novice picks remain). */
async function pickWrit(actor) {
  const legate = actor.system.legate;
  const archetypes = archetypesOf(actor);
  const owned = actor.items.filter(i => i.type === "art").map(i => i.name);
  const auto = name => LEGATE_FREE_WRITS.some(n => same(n, name));
  const picked = actor.items.filter(i => i.type === "art" && i.system.category && !auto(i.name)).map(i => i.system.category);
  // A novice's last free pick must suit their class if the first didn't (p.359).
  const last = legate.writPicks === 1 && picked.length === LEGATE_START_PICKS - 1;
  const writs = (await gatherWrits()).filter(w => !owned.some(o => same(o, w.name)) && !auto(w.name)
    && (!last || validNoviceWrits([...picked, w.system.category], archetypes)));
  if (!writs.length) {
    ui.notifications.warn(game.i18n.localize("WWN.Legate.noWrits"));
    return null;
  }
  const free = legate.writPicks > 0;
  const options = writs.map(w => {
    const inClass = writInClass(w.system.category, archetypes);
    const cost = free ? 0 : legateCost("writ", { inClass });
    const cat = game.i18n.localize(`WWN.Legate.category.${w.system.category}`);
    return `<option value="${w.uuid}" data-cost="${cost}">${w.name} (${cat}${free ? "" : `, ${cost} XP`})</option>`;
  }).join("");
  const hint = free
    ? game.i18n.format("WWN.Legate.freePicks", { count: legate.writPicks })
    : game.i18n.format("WWN.Legate.xpLeft", { xp: legate.xp });
  const uuid = await foundry.applications.api.DialogV2.prompt({
    window: { title: game.i18n.localize("WWN.Legate.buy.writ"), icon: "fa-solid fa-crown" },
    content: `<div class="wwn-auto wwn-dialog"><p class="hint">${hint}</p><label>${game.i18n.localize("WWN.Legate.writ")} <select name="writ">${options}</select></label></div>`,
    rejectClose: false,
    ok: { label: game.i18n.localize("WWN.Legate.learn"), callback: (event, button) => button.form.elements.writ.value }
  });
  if (!uuid) return null;
  const writ = writs.find(w => w.uuid === uuid);
  const cost = free ? 0 : legateCost("writ", { inClass: writInClass(writ.system.category, archetypes) });
  if (legate.xp < cost) {
    ui.notifications.warn(game.i18n.format("WWN.Legate.notEnough", { cost }));
    return null;
  }
  await actor.createEmbeddedDocuments("Item", [(await fromUuid(uuid)).toObject()]);
  await actor.update(free ? { "system.legate.writPicks": legate.writPicks - 1 } : { "system.legate.xp": legate.xp - cost });
  return postNotice({ actor, label: game.i18n.localize("WWN.Legate.label"), lines: [game.i18n.format("WWN.Legate.learned", { name: writ.name })] });
}
