import { WwnActorSheet, effectContext } from "./base-actor-sheet.mjs";

/** NPC sheet built around the WWN stat line. */
export class WwnNpcSheet extends WwnActorSheet {
  static DEFAULT_OPTIONS = {
    classes: ["npc"],
    position: { width: 680, height: 680 },
    actions: {
      rollNpcAttack: WwnNpcSheet.#onAttack,
      rollMorale: WwnNpcSheet.#onMorale,
      rollInstinct: WwnNpcSheet.#onInstinct,
      rollNpcSkill: WwnNpcSheet.#onSkill
    }
  };

  static PARTS = {
    sheet: { template: "systems/wwn-auto/templates/actor/npc-sheet.hbs", scrollable: [".npc-body"] }
  };

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    context.items = [...this.document.items];
    const weapons = context.items.filter(i => i.type === "weapon");
    context.weapons = weapons.map(w => {
      const s = w.system;
      const range = s.range?.normal ? `${s.range.normal}'${s.range.max && s.range.max !== s.range.normal ? `/${s.range.max}'` : ""}` : "";
      const shock = s.shock?.value > 0 ? `${s.shock.value}/${s.shock.ac > 0 ? s.shock.ac : "-"}` : "\u2014";
      return { id: w.id, name: w.name, img: w.img, damage: s.damage, shock, range };
    });
    context.abilities = context.items.filter(i => i.type !== "weapon");
    // The stat line's own attack stays unless it only says "use the weapon" and weapons exist.
    context.showStatAttack = !(weapons.length && /wpn/i.test(String(context.system.damage)));
    context.attackCount = weapons.length + (context.showStatAttack ? 1 : 0);
    context.summaries = {};
    for (const item of context.items) context.summaries[item.id] = await this._enrich(item.system.description || `<p>${game.i18n.localize("WWN.NoDescription")}</p>`);
    context.expanded = Object.fromEntries([...(this._expanded ?? [])].map(id => [id, true]));
    const hp = context.system.hp;
    context.hpPct = Math.max(0, Math.min(100, Math.round((Number(hp.value) || 0) / Math.max(1, Number(hp.max) || 0) * 100)));
    context.enrichedNotes = await this._enrich(context.system.notes);
    Object.assign(context, effectContext(this.document));
    return context;
  }

  static #onAttack(event, target) {
    return this.document.rollNpcAttack(target.closest("[data-item-id]")?.dataset.itemId);
  }

  static #onMorale() {
    return this.document.rollMorale();
  }

  static #onInstinct() {
    return this.document.rollInstinct();
  }

  static #onSkill() {
    return this.document.rollNpcSkill();
  }
}
