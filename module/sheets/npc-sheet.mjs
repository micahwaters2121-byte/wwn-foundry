import { WwnActorSheet } from "./base-actor-sheet.mjs";

/** NPC sheet built around the WWN stat line. */
export class WwnNpcSheet extends WwnActorSheet {
  static DEFAULT_OPTIONS = {
    classes: ["npc"],
    position: { width: 620, height: 640 },
    actions: {
      rollNpcAttack: WwnNpcSheet.#onAttack,
      rollMorale: WwnNpcSheet.#onMorale
    }
  };

  static PARTS = {
    sheet: { template: "systems/wwn-auto/templates/actor/npc-sheet.hbs", scrollable: [".npc-body"] }
  };

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    context.items = [...this.document.items];
    context.enrichedNotes = await this._enrich(context.system.notes);
    return context;
  }

  static #onAttack() {
    return this.document.rollNpcAttack();
  }

  static #onMorale() {
    return this.document.rollMorale();
  }
}
