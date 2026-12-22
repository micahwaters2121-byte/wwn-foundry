/** Quick NPC and monster builder: a stat line from a template, adjusted and saved as an actor. */
import { npcAverageHp, npcHpFormula, npcSave } from "../rules/generators.mjs";
import { copyData, ensureFolder, gatherFlagged } from "./content.mjs";

const STAT_FIELDS = ["hd", "ac", "attackBonus", "attacks", "damage", "shock", "move", "morale", "instinct", "skill", "save", "creatureType"];

export const BLANK_STAT = {
  hd: 1, ac: 10, attackBonus: 1, attacks: 1, damage: "1d6", shock: "", move: "30'", morale: 7, instinct: 5, skill: 1,
  save: npcSave(1), creatureType: ""
};

/** Stat-line templates, grouped for the picker. */
export async function gatherTemplates() {
  const found = await gatherFlagged("Actor", "npcTemplate", STAT_FIELDS.map(f => `system.${f}`));
  return found.sort((a, b) => (a.flag.order ?? 0) - (b.flag.order ?? 0) || a.name.localeCompare(b.name));
}

/** A stat line read from a template's system data, with gaps filled. */
export function statFrom(system) {
  return Object.fromEntries(STAT_FIELDS.map(f => [f, system?.[f] ?? BLANK_STAT[f]]));
}

/**
 * Create the actor.
 * @param {object} choice
 * @param {string} choice.name
 * @param {object} choice.stat
 * @param {string} [choice.templateUuid]  its items and picture are copied too
 * @param {string} [choice.weaponUuid]
 * @param {boolean} choice.rollHp         roll hit points rather than take the average
 * @param {string} [choice.notes]         HTML
 */
export async function createNpc({ name, stat, templateUuid, weaponUuid, rollHp, notes = "" }) {
  const template = templateUuid ? await copyData(templateUuid) : null;
  const hp = rollHp ? (await new Roll(npcHpFormula(stat.hd)).evaluate()).total : npcAverageHp(stat.hd);
  const items = template?.items ?? [];
  const weapon = weaponUuid ? await copyData(weaponUuid) : null;
  if (weapon) items.push(weapon);
  const folder = await ensureFolder("Actor", game.i18n.localize("WWN.GM.folder.creatures"));
  return CONFIG.Actor.documentClass.create({
    name, type: "npc", img: template?.img ?? "icons/svg/mystery-man.svg", folder: folder.id, items,
    system: { ...stat, hp: { value: hp, max: hp }, notes: `${template?.system?.notes ?? ""}${notes}` }
  });
}
