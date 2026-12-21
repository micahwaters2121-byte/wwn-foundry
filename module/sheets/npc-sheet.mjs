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
    const hp = context.system.hp;
    context.hpPct = Math.max(0, Math.min(100, Math.round((Number(hp.value) || 0) / Math.max(1, Number(hp.max) || 0) * 100)));
    context.enrichedNotes = await this._enrich(context.system.notes);
    Object.assign(context, effectContext(this.document));
    return context;
  }

  static #onAttack() {
    return this.document.rollNpcAttack();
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
