/** The attribute and skill an actor does best with, for checks that allow a choice. */
import { readiedArmor } from "./foci-actions.mjs";
import { skillKey } from "../rules/builder.mjs";
import { armorCheckPenalty, checkBonus, effectiveSkill } from "../rules/effects.mjs";
import { polymathLevel, skillDice } from "../rules/foci.mjs";

const skillItem = (actor, name) => actor.items.find(i => i.type === "skill" && skillKey(i.name) === skillKey(name));

/** Best attribute and skill for a check, by total bonus. */
export function bestPair(actor, attributes, skills) {
  if (!actor) return null;
  if (actor.type !== "character") return { bonus: actor.system.skill ?? 0, level: actor.system.skill ?? 0, dice: "2d6", label: game.i18n.localize("WWN.NPC.skill") };
  const { rules, foci = {}, attributes: scores = {} } = actor.system;
  const specialties = actor.items.filter(i => i.type === "focus" && i.system.skill).map(i => i.system.skill);
  const options = skills.flatMap(name => {
    const item = skillItem(actor, name);
    const level = polymathLevel(foci, effectiveSkill(rules, name, item?.system.level ?? -1), ["punch", "stab", "shoot"].includes(skillKey(name)));
    // Heavy armor hinders Exert, and medium armor Sneak as well.
    const hindered = armorCheckPenalty(rules, name, readiedArmor(actor));
    return attributes.map(a => ({
      skill: name, level, dice: skillDice(foci, name, specialties), bonus: level + (scores[a]?.mod ?? 0) + checkBonus(rules, name) + hindered,
      label: `${game.i18n.localize(`WWN.AttributeAbbr.${a}`)}/${name}-${level}`
    }));
  });
  return options.sort((a, b) => b.bonus - a.bonus)[0];
}
