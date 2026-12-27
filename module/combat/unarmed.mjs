/** The unarmed attack every character has, whether or not it is on their sheet. */

/** As in the equipment list: 1d2, Str or Dex, Punch skill, no Shock. */
export const UNARMED = {
  type: "weapon", img: "icons/svg/combat.svg",
  system: { damage: "1d2", attributes: ["str", "dex"], skill: "punch", shock: { value: 0, ac: 0 }, encumbrance: 0, location: "readied" }
};

/** The character's unarmed attack, made from the book's numbers the first time it's needed. */
export async function unarmedWeapon(actor) {
  const owned = actor.items.find(i => i.type === "weapon" && i.system.skill === "punch");
  if (owned || !actor.isOwner) return owned ?? null;
  const [item] = await actor.createEmbeddedDocuments("Item", [{ ...UNARMED, name: game.i18n.localize("WWN.Combat.unarmed") }]);
  return item;
}

/** Damage of an unarmed attack that hits. A creature armed with "Wpn" has only its fists. */
export function unarmedDamage(actor) {
  if (actor.type === "npc") {
    const formula = String(actor.system.damage || UNARMED.system.damage).trim().replace(/wpn/gi, UNARMED.system.damage);
    return Roll.validate(formula) ? formula : UNARMED.system.damage;
  }
  const owned = actor.items.find(i => i.type === "weapon" && i.system.skill === "punch");
  return actor.attackParts(owned ?? { system: UNARMED.system }).damage;
}
