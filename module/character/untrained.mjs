/**
 * "Untrained Skill": a skill item at level -1 on every character, so a check in a
 * skill the character doesn't have can be rolled from the sheet with the -1 the book gives.
 */
const SYSTEM = "wwn-auto";

/** True for the untrained-skill item. */
export const isUntrained = item => !!item?.getFlag?.(SYSTEM, "untrained") || !!item?.flags?.[SYSTEM]?.untrained;

/** Source data for a new untrained-skill item. */
export function untrainedSkillData() {
  return {
    name: game.i18n.localize("WWN.Skill.untrained"),
    type: "skill",
    img: "icons/svg/dice-target.svg",
    system: { level: -1, description: `<p>${game.i18n.localize("WWN.Skill.untrainedHint")}</p>` },
    flags: { [SYSTEM]: { untrained: true } }
  };
}

/** Give a character the item if it lacks one. */
export async function ensureUntrainedSkill(actor) {
  if (actor?.type !== "character" || actor.items.some(isUntrained)) return;
  await actor.createEmbeddedDocuments("Item", [untrainedSkillData()]);
}
