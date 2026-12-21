/**
 * Combat with WWN initiative: by side (default) or individually.
 */
import { sideInitiative, sideModifier, sideOf } from "../rules/initiative.mjs";

const SYSTEM = "wwn-auto";

export class WwnCombat extends Combat {
  /** @override */
  async rollInitiative(ids, options = {}) {
    if (game.settings.get(SYSTEM, "initiativeMode") !== "group") return super.rollInitiative(ids, options);
    ids = typeof ids === "string" ? [ids] : ids;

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
      const existing = members.find(c => c.initiative != null && !ids.includes(c.id));
      let value = existing?.initiative;
      if (value == null) {
        const mod = sideModifier(members.map(c => c.actor?.getRollData().initiativeMod ?? 0));
        const roll = await new Roll("1d8 + @mod", { mod }).evaluate();
        value = sideInitiative(side, roll.total - mod, mod);
        await roll.toMessage({
          flavor: game.i18n.format("WWN.Initiative.side", { side: game.i18n.localize(`WWN.Initiative.${side}`) }),
          speaker: { alias: game.i18n.localize(`WWN.Initiative.${side}`) }
        }, { rollMode: side === "party" ? "publicroll" : (options.messageOptions?.rollMode ?? game.settings.get("core", "rollMode")) });
      }
      for (const c of wanted.filter(m => sideFor(m) === side)) updates.push({ _id: c.id, initiative: value });
    }
    if (updates.length) await this.updateEmbeddedDocuments("Combatant", updates);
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
  CONFIG.Combat.initiative = { formula: "1d8 + @initiativeMod + @tieBreak", decimals: 2 };
}
