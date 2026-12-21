const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ItemSheetV2 } = foundry.applications.sheets;

/** One sheet for every item type; the details part switches on type. */
export class WwnItemSheet extends HandlebarsApplicationMixin(ItemSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["wwn-auto", "sheet", "item"],
    position: { width: 520, height: 560 },
    window: { resizable: true },
    form: { submitOnChange: true },
    actions: {
      addProgressionRow: WwnItemSheet.#onAddRow,
      removeProgressionRow: WwnItemSheet.#onRemoveRow
    }
  };

  static PARTS = {
    sheet: { template: "systems/wwn-auto/templates/item/item-sheet.hbs", scrollable: [".item-body"] }
  };

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const item = this.document;
    const enrich = html => foundry.applications.ux.TextEditor.implementation.enrichHTML(html ?? "", {
      secrets: item.isOwner, relativeTo: item
    });
    Object.assign(context, {
      item,
      system: item.system,
      config: CONFIG.WWN,
      isType: Object.fromEntries(Object.keys(CONFIG.Item.dataModels).map(t => [t, t === item.type])),
      isPhysical: item.system.isPhysical,
      typeLabel: game.i18n.localize(`TYPES.Item.${item.type}`),
      animatable: ["weapon", "spell", "art"].includes(item.type),
      animation: item.flags?.["wwn-auto"]?.animation ?? {},
      enrichedDescription: await enrich(item.system.description),
      attributeChoices: Object.entries(CONFIG.WWN.attributes).map(([key, label]) => ({
        key, label, checked: item.system.attributes?.has?.(key) ?? false
      }))
    });
    if (item.type === "focus") {
      context.enrichedLevelOne = await enrich(item.system.levels.one);
      context.enrichedLevelTwo = await enrich(item.system.levels.two);
    }
    return context;
  }

  /** Checkbox groups submit as arrays; turn the weapon attribute boxes into a set. */
  _processFormData(event, form, formData) {
    const data = super._processFormData(event, form, formData);
    if (this.document.type === "weapon") {
      const picked = Object.keys(CONFIG.WWN.attributes).filter(k => form.querySelector(`[name="attr-${k}"]`)?.checked);
      foundry.utils.setProperty(data, "system.attributes", picked);
      for (const k of Object.keys(CONFIG.WWN.attributes)) delete data[`attr-${k}`];
    }
    // Indexed fields such as system.progression.0.level arrive as an object.
    for (const path of ["system.progression", "system.quickSkills", "system.growth", "system.learning"]) {
      const rows = foundry.utils.getProperty(data, path);
      if (rows && typeof rows === "object" && !Array.isArray(rows)) {
        foundry.utils.setProperty(data, path, Object.keys(rows).sort((a, b) => a - b).map(k => rows[k]));
      }
    }
    return data;
  }

  static #onAddRow() {
    const rows = this.document.system.toObject().progression;
    const level = (rows.at(-1)?.level ?? 0) + 1;
    if (level > 10) return;
    return this.document.update({ "system.progression": [...rows, { level, attackBonus: 0, focusPicks: "" }] });
  }

  static #onRemoveRow(event, target) {
    const index = Number(target.dataset.index);
    const rows = this.document.system.toObject().progression.filter((_, i) => i !== index);
    return this.document.update({ "system.progression": rows });
  }
}
