import { modifierOptions } from "../rules/attributes.mjs";
import { AnimationPicker } from "../animation/picker.mjs";
import { factionItemContext } from "../faction/sheet.mjs";
import { shipItemContext } from "../data/ship-items.mjs";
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
      removeProgressionRow: WwnItemSheet.#onRemoveRow,
      pickAnimation: WwnItemSheet.#onPickAnimation,
      effectCreate: WwnItemSheet.#onEffectCreate,
      effectEdit: WwnItemSheet.#onEffectEdit,
      effectDelete: WwnItemSheet.#onEffectDelete,
      addModifier: WwnItemSheet.#onAddModifier,
      removeModifier: WwnItemSheet.#onRemoveModifier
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
      faction: factionItemContext(item),
      ship: shipItemContext(item),
      typeLabel: game.i18n.localize(`TYPES.Item.${item.type}`),
      animatable: ["weapon", "spell", "art"].includes(item.type),
      hasEffects: ["spell", "art", "weapon", "armor", "gear", "focus", "feature"].includes(item.type),
      effects: item.effects.map(e => ({ id: e.id, name: e.name, img: e.img })),
      spellSaves: { "": "WWN.Spell.noSave", physical: "WWN.Save.physical", evasion: "WWN.Save.evasion", mental: "WWN.Save.mental", luck: "WWN.Save.luck" },
      spellOnSave: { none: "WWN.Spell.onSave.none", half: "WWN.Spell.onSave.half", negate: "WWN.Spell.onSave.negate" },
      animation: item.flags?.["wwn-auto"]?.animation ?? {},
      enrichedDescription: await enrich(item.system.description),
      attributeChoices: Object.entries(CONFIG.WWN.attributes).map(([key, label]) => ({
        key, label, checked: item.system.attributes?.has?.(key) ?? false
      }))
    });
    context.heroicKinds = { warrior: "WWN.Heroic.kind.warrior", expert: "WWN.Heroic.kind.expert", mage: "WWN.Heroic.kind.mage", adventurer: "WWN.Heroic.kind.adventurer" };
    context.heroicFrays = { "": "WWN.Heroic.noFray", warrior: "WWN.Heroic.kind.warrior", expert: "WWN.Heroic.kind.expert", mage: "WWN.Heroic.kind.mage" };
    context.writCategories = { "": "WWN.Legate.category.none", martial: "WWN.Legate.category.martial", skillful: "WWN.Legate.category.skillful", sorcerous: "WWN.Legate.category.sorcerous", universal: "WWN.Legate.category.universal" };
    if (item.type === "class") {
      context.castingKinds = { "": "WWN.Class.castingDaily", points: "WWN.Class.castingPoints" };
      context.castingRows = item.system.spellcaster && item.system.casting === "points"
        ? Array.from({ length: 10 }, (_, index) => ({ index, level: index + 1, points: 0, prepared: 0, ...item.system.castingTable[index] })) : null;
    }
    if (item.type === "focus") {
      context.archetypeLimits = { "": "WWN.Focus.anyClass", warrior: "WWN.Class.warrior", expert: "WWN.Class.expert", mage: "WWN.Class.mage" };
      context.modifierRows = item.system.modifiers.map((m, index) => {
        const options = modifierOptions(m.options);
        const choices = { "": m.optional ? "WWN.Focus.modSkip" : "WWN.Focus.modUnpicked" };
        for (const k of options) choices[k] = CONFIG.WWN.attributes[k];
        const picked = item.system.modChoices[index] ?? "";
        const chosen = options.includes(picked) ? picked : (options.length === 1 && !m.optional ? options[0] : "");
        return { index, ...m, choices, chosen };
      });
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
    for (const path of ["system.progression", "system.castingTable", "system.quickSkills", "system.growth", "system.learning", "system.modifiers", "system.modChoices"]) {
      const rows = foundry.utils.getProperty(data, path);
      const stored = foundry.utils.getProperty(this.document._source ?? {}, path);
      if (rows && typeof rows === "object" && !Array.isArray(rows)) {
        foundry.utils.setProperty(data, path, Object.keys(rows).sort((a, b) => a - b)
          // Keep what a row holds that the form doesn't show.
          .map(k => (typeof rows[k] === "object" ? { ...stored?.[k], ...rows[k] } : rows[k])));
      }
    }
    return data;
  }

  static #onAddModifier() {
    const rows = this.document.system.toObject().modifiers;
    return this.document.update({ "system.modifiers": [...rows, { options: "any", value: 1, limit: null, optional: false }] });
  }

  static #onRemoveModifier(event, target) {
    const index = Number(target.dataset.index);
    const sys = this.document.system.toObject();
    return this.document.update({
      "system.modifiers": sys.modifiers.filter((_, i) => i !== index),
      "system.modChoices": sys.modChoices.filter((_, i) => i !== index)
    });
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

  static async #onEffectCreate() {
    // Spell and art effects are applied to targets from the chat card, so they don't transfer to the owner.
    const transfer = !["spell", "art"].includes(this.document.type);
    const [effect] = await this.document.createEmbeddedDocuments("ActiveEffect", [{
      name: game.i18n.localize("WWN.Effect.new"), img: this.document.img, transfer, origin: this.document.uuid
    }]);
    effect?.sheet.render(true);
  }

  static #onEffectEdit(event, target) {
    const id = target.closest("[data-effect-id]")?.dataset.effectId;
    this.document.effects.get(id)?.sheet.render(true);
  }

  static async #onEffectDelete(event, target) {
    const id = target.closest("[data-effect-id]")?.dataset.effectId;
    await this.document.effects.get(id)?.delete();
  }

  static #onPickAnimation(event, target) {
    new AnimationPicker(this.document, target.dataset.field).render(true);
  }
}
