const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ActorSheetV2 } = foundry.applications.sheets;

/** Shared behaviour for WWN actor sheets. */
export class WwnActorSheet extends HandlebarsApplicationMixin(ActorSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["wwn-auto", "sheet", "actor"],
    window: { resizable: true },
    form: { submitOnChange: true },
    actions: {
      itemCreate: WwnActorSheet.#onItemCreate,
      itemEdit: WwnActorSheet.#onItemEdit,
      itemDelete: WwnActorSheet.#onItemDelete,
      rollSave: WwnActorSheet.#onRollSave
    }
  };

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const actor = this.document;
    Object.assign(context, {
      actor,
      system: actor.system,
      config: CONFIG.WWN,
      isGM: game.user.isGM
    });
    return context;
  }

  async _preparePartContext(partId, context, options) {
    context = await super._preparePartContext(partId, context, options);
    if (context.tabs?.[partId]) context.tab = context.tabs[partId];
    return context;
  }

  async _enrich(html) {
    return foundry.applications.ux.TextEditor.implementation.enrichHTML(html ?? "", {
      secrets: this.document.isOwner,
      rollData: this.document.getRollData(),
      relativeTo: this.document
    });
  }

  _itemFromEvent(target) {
    const id = target.closest("[data-item-id]")?.dataset.itemId;
    return this.document.items.get(id);
  }

  static async #onItemCreate(event, target) {
    const type = target.dataset.type;
    const name = game.i18n.format("WWN.Item.new", { type: game.i18n.localize(`TYPES.Item.${type}`) });
    const system = target.dataset.location ? { location: target.dataset.location } : {};
    const [item] = await this.document.createEmbeddedDocuments("Item", [{ name, type, system }]);
    item?.sheet.render(true);
  }

  static #onItemEdit(event, target) {
    this._itemFromEvent(target)?.sheet.render(true);
  }

  static async #onItemDelete(event, target) {
    const item = this._itemFromEvent(target);
    if (!item) return;
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: game.i18n.format("WWN.Item.deleteTitle", { name: item.name }) },
      content: `<p>${game.i18n.format("WWN.Item.deleteConfirm", { name: item.name })}</p>`
    });
    if (ok) await item.delete();
  }

  static #onRollSave(event, target) {
    return this.document.rollSave(target.dataset.save);
  }
}
