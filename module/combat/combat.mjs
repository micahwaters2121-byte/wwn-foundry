/**
 * Combat with WWN initiative: by side (default) or individually.
 */
import { sideInitiative, sideModifier, sideOf } from "../rules/initiative.mjs";
import { hideEnemyInfo, isSecretCreature } from "../secrecy.mjs";

const SYSTEM = "wwn-auto";

export class WwnCombat extends Combat {
  /** @override */
  async rollInitiative(ids, options = {}) {
    ids = typeof ids === "string" ? [ids] : ids;
    if (game.settings.get(SYSTEM, "initiativeMode") !== "group") return this.#rollIndividually(ids, options);

    const sideFor = c => sideOf({
      disposition: c.token?.disposition ?? -1,
      playerOwned: c.actor?.hasPlayerOwner ?? false
    });

    // Roll once per side that has someone in `ids` without initiative yet,
    // reusing a side's existing result if a member already rolled.
    const wanted = ids.map(id => this.combatants.get(id)).filter(Boolean);
    const sides = new Set(wanted.map(sideFor));
    const updates = [];
    for (const side of sides) {
      const members = this.combatants.filter(c => sideFor(c) === side);
      // Alert 2 lifts its owner above the side's own result, so that part is taken off and added per combatant.
      const first = c => c.actor?.getRollData().initiativeFirst ?? 0;
      const existing = members.find(c => c.initiative != null && !ids.includes(c.id));
      let value = existing ? existing.initiative - first(existing) : null;
      if (value == null) {
        // Alert adds +1 to its side's roll; several Alert heroes don't stack.
        const data = members.map(c => c.actor?.getRollData() ?? {});
        const mod = sideModifier(data.map(d => (d.initiativeMod ?? 0) - (d.initiativeFirst ?? 0))) + Math.max(0, ...data.map(d => d.initiativeSideBonus ?? 0));
        const roll = await new Roll("1d8 + @mod", { mod }).evaluate();
        value = sideInitiative(side, roll.total - mod, mod);
        await roll.toMessage({
          flavor: game.i18n.format("WWN.Initiative.side", { side: game.i18n.localize(`WWN.Initiative.${side}`) }),
          speaker: { alias: game.i18n.localize(`WWN.Initiative.${side}`) }
        }, { rollMode: side === "party" ? "publicroll" : (hideEnemyInfo() ? "gmroll" : (options.messageOptions?.rollMode ?? game.settings.get("core", "rollMode"))) });
      }
      for (const c of wanted.filter(m => sideFor(m) === side)) updates.push({ _id: c.id, initiative: value + first(c) });
    }
    if (updates.length) await this.updateEmbeddedDocuments("Combatant", updates);
    return this;
  }

  /** Individual initiative, with creatures' rolls whispered to the GM when enemy info is hidden. */
  async #rollIndividually(ids, options) {
    if (!hideEnemyInfo()) return super.rollInitiative(ids, options);
    const secret = id => isSecretCreature(this.combatants.get(id)?.actor);
    const open = ids.filter(id => !secret(id));
    const hidden = ids.filter(secret);
    if (open.length) await super.rollInitiative(open, options);
    if (hidden.length) {
      await super.rollInitiative(hidden, { ...options, messageOptions: { ...options.messageOptions, rollMode: "gmroll" } });
    }
    return this;
  }
}

export function registerCombat() {
  game.settings.register(SYSTEM, "initiativeMode", {
    name: "WWN.Settings.initiative.name",
    hint: "WWN.Settings.initiative.hint",
    scope: "world",
    config: true,
    type: String,
    choices: { group: "WWN.Settings.initiative.group", individual: "WWN.Settings.initiative.individual" },
    default: "group"
  });
  CONFIG.Combat.documentClass = WwnCombat;
  CONFIG.Combat.initiative = { formula: "@initiativeDie + @initiativeMod + @tieBreak", decimals: 2 };
}
