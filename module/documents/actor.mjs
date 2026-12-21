import { rollAttack } from "../combat/attack-card.mjs";
import { parseShock } from "../rules/attack.mjs";

/** Actor document with WWN roll helpers. */
export class WwnActor extends Actor {
  /** Roll a saving throw: d20, success on meeting or beating the target. */
  async rollSave(key) {
    const target = this.type === "npc" ? this.system.save : this.system.saves?.[key];
    if (target == null) return null;
    const roll = await new Roll("1d20").evaluate();
    const success = roll.total >= target;
    const label = this.type === "npc" ? game.i18n.localize("WWN.Save.label") : game.i18n.localize(CONFIG.WWN.saves[key]);
    return roll.toMessage({
      speaker: ChatMessage.getSpeaker({ actor: this }),
      flavor: `${label} (${target}+): <strong>${game.i18n.localize(success ? "WWN.Roll.success" : "WWN.Roll.failure")}</strong>`
    });
  }

  /** Roll a skill check: 2d6 + skill level + chosen attribute modifier. */
  async rollSkill(itemId, attribute = null) {
    const skill = this.items.get(itemId);
    if (!skill) return null;
    const attr = attribute ?? skill.system.attribute ?? null;
    const mod = attr ? (this.system.attributes?.[attr]?.mod ?? 0) : 0;
    const level = skill.system.level;
    const roll = await new Roll("2d6 + @level + @mod", { level, mod }).evaluate();
    const attrLabel = attr ? ` + ${game.i18n.localize(CONFIG.WWN.attributes[attr])}` : "";
    return roll.toMessage({
      speaker: ChatMessage.getSpeaker({ actor: this }),
      flavor: `${skill.name}-${level}${attrLabel}`
    });
  }

  /** Attack with a weapon against the user's targeted tokens. */
  async rollAttack(itemId) {
    const weapon = this.items.get(itemId);
    if (!weapon) return null;
    const { hit, damage, attrMod } = this.attackParts(weapon);
    const shock = weapon.system.shock.value > 0 ? { ...weapon.system.shock } : null;
    return rollAttack({
      actor: this, item: weapon, label: weapon.name,
      hitBonus: hit, damageFormula: damage,
      shock, shockBonus: attrMod,
      melee: weapon.system.skill !== "shoot"
    });
  }

  /** Hit bonus and damage formula for a weapon owned by a character. */
  attackParts(weapon) {
    const sys = this.system;
    const w = weapon.system;
    const mods = [...w.attributes].map(a => sys.attributes?.[a]?.mod ?? 0);
    const attrMod = mods.length ? Math.max(...mods) : 0;
    const skill = this.items.find(i => i.type === "skill" && i.name.toLowerCase() === w.skill);
    const skillLevel = skill?.system.level ?? -1;
    const hit = (sys.attackBonus ?? 0) + (skillLevel >= 0 ? skillLevel : -2) + attrMod;
    let damage = `${w.damage} + ${attrMod}`;
    if (w.skill === "punch" && skillLevel > 0) damage += ` + ${skillLevel}`;
    return { hit, damage, attrMod, skillLevel };
  }

  /** NPC attack using the stat line; its Shock already includes modifiers. */
  async rollNpcAttack() {
    return rollAttack({
      actor: this, label: `${this.name}: ${game.i18n.localize("WWN.NPC.attack")}`,
      hitBonus: this.system.attackBonus,
      damageFormula: this.system.damage || "1d6",
      shock: parseShock(this.system.shock)
    });
  }

  /** Morale check: 2d6, the creature breaks if it rolls over its Morale. */
  async rollMorale() {
    const roll = await new Roll("2d6").evaluate();
    const holds = roll.total <= this.system.morale;
    return roll.toMessage({
      speaker: ChatMessage.getSpeaker({ actor: this }),
      flavor: `${game.i18n.localize("WWN.NPC.morale")} (${this.system.morale}): <strong>${game.i18n.localize(holds ? "WWN.Roll.holds" : "WWN.Roll.breaks")}</strong>`
    });
  }
}
