import { nameTabs } from "../look.mjs";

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
      rollSave: WwnActorSheet.#onRollSave,
      toggleSummary: WwnActorSheet.#onToggleSummary,
      effectCreate: WwnActorSheet.#onEffectCreate,
      effectEdit: WwnActorSheet.#onEffectEdit,
      effectDelete: WwnActorSheet.#onEffectDelete,
      effectToggle: WwnActorSheet.#onEffectToggle,
      qtyStep: WwnActorSheet.#onQtyStep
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

  /** In a narrow window the sidebar sits above the tab, so bring the picked tab into view. */
  changeTab(tab, group, options) {
    super.changeTab(tab, group, options);
    const content = this.element?.querySelector(".window-content");
    const side = content?.querySelector(".sheet-side");
    const section = content?.querySelector(`section.tab.active[data-group="${group}"]`);
    if (!side || !section) return;
    const top = section.getBoundingClientRect().top;
    if (top >= side.getBoundingClientRect().bottom) content.scrollTop += top - content.getBoundingClientRect().top;
  }

  /** Keep each tab's search text across re-renders and hide rows that do not match. */
  async _onRender(context, options) {
    await super._onRender(context, options);
    nameTabs(this);
    // Quantity typed straight into an inventory row.
    for (const input of this.element.querySelectorAll(".item-qty input")) {
      input.addEventListener("change", event => {
        event.stopPropagation();
        const item = this.document.items.get(input.closest("[data-item-id]")?.dataset.itemId);
        const value = Math.max(0, Math.floor(Number(input.value) || 0));
        if (item && value !== item.system.quantity) item.update({ "system.quantity": value });
      });
    }
    this._filters ??= {};
    for (const input of this.element.querySelectorAll("input.item-filter")) {
      const tab = input.closest("[data-tab]")?.dataset.tab ?? "sheet";
      input.value = this._filters[tab] ?? "";
      const apply = () => {
        this._filters[tab] = input.value;
        filterRows(input.closest("[data-tab]") ?? this.element, input.value);
      };
      input.addEventListener("input", apply);
      input.addEventListener("change", event => event.stopPropagation());
      apply();
    }
  }

  _itemFromEvent(target) {
    const id = target.closest("[data-item-id]")?.dataset.itemId;
    return this.document.items.get(id);
  }

  /** The − and + beside an inventory row's quantity. */
  static #onQtyStep(event, target) {
    const item = this.document.items.get(target.closest("[data-item-id]")?.dataset.itemId);
    if (!item) return null;
    const value = Math.max(0, (item.system.quantity ?? 0) + Number(target.dataset.step || 0));
    return item.update({ "system.quantity": value });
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
      content: `<div class="wwn-auto wwn-dialog"><p>${game.i18n.format("WWN.Item.deleteConfirm", { name: foundry.utils.escapeHTML(item.name) })}</p></div>`
    });
    if (ok) await item.delete();
  }

  /** Show or hide an item's description under its row, remembered across re-renders. */
  static #onToggleSummary(event, target) {
    const row = target.closest("[data-item-id]");
    if (!row) return;
    this._expanded ??= new Set();
    const id = row.dataset.itemId;
    const open = !this._expanded.has(id);
    if (open) this._expanded.add(id);
    else this._expanded.delete(id);
    row.querySelector(".item-summary")?.classList.toggle("open", open);
  }

  async _effectFromEvent(target) {
    const uuid = target.closest("[data-effect-uuid]")?.dataset.effectUuid;
    return uuid ? fromUuid(uuid) : null;
  }

  static async #onEffectCreate(event, target) {
    const kind = target.dataset.kind;
    const data = {
      name: game.i18n.localize("WWN.Effect.new"),
      img: "icons/svg/aura.svg",
      origin: this.document.uuid,
      disabled: kind === "inactive",
      duration: kind === "temporary" ? { value: 1, units: "rounds" } : {}
    };
    const [effect] = await this.document.createEmbeddedDocuments("ActiveEffect", [data]);
    effect?.sheet.render(true);
  }

  static async #onEffectEdit(event, target) {
    (await this._effectFromEvent(target))?.sheet.render(true);
  }

  static async #onEffectDelete(event, target) {
    const effect = await this._effectFromEvent(target);
    if (!effect) return;
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: game.i18n.format("WWN.Item.deleteTitle", { name: effect.name }) },
      content: `<div class="wwn-auto wwn-dialog"><p>${game.i18n.format("WWN.Item.deleteConfirm", { name: foundry.utils.escapeHTML(effect.name) })}</p></div>`
    });
    if (ok) await effect.delete();
  }

  static async #onEffectToggle(event, target) {
    const effect = await this._effectFromEvent(target);
    return effect?.update({ disabled: !effect.disabled });
  }

  static #onRollSave(event, target) {
    return this.document.rollSave(target.dataset.save);
  }
}

/** Hide item rows whose name does not contain the search text. */
export function filterRows(root, text) {
  const needle = text.trim().toLowerCase();
  for (const row of root.querySelectorAll(".item-row")) {
    const name = row.querySelector(".item-name")?.textContent.toLowerCase() ?? "";
    row.hidden = !!needle && !name.includes(needle);
  }
}

/** Fields an Active Effect can usefully change, for the hint table on the Effects tab. */
export const EFFECT_KEYS = [
  ["system.bonuses.ac", "WWN.Effect.key.ac"],
  ["system.bonuses.attack", "WWN.Effect.key.attack"],
  ["system.bonuses.saves.physical", "WWN.Effect.key.physical"],
  ["system.bonuses.saves.evasion", "WWN.Effect.key.evasion"],
  ["system.bonuses.saves.mental", "WWN.Effect.key.mental"],
  ["system.bonuses.saves.luck", "WWN.Effect.key.luck"],
  ["system.attributes.str.value", "WWN.Effect.key.attribute"]
];

/** Effects on the actor and its items, grouped the way the Effects tab shows them. */
export function effectContext(actor) {
  const groups = { temporary: [], passive: [], inactive: [] };
  for (const effect of actor.allApplicableEffects()) {
    const kind = effect.disabled ? "inactive" : (effect.isTemporary ? "temporary" : "passive");
    const parent = effect.parent;
    groups[kind].push({
      uuid: effect.uuid, name: effect.name, img: effect.img, disabled: effect.disabled,
      sourceName: parent === actor ? game.i18n.localize("WWN.Effect.self") : (parent?.name ?? ""),
      duration: effect.duration?.label ?? ""
    });
  }
  return {
    effectGroups: [
      { kind: "temporary", label: "WWN.Effect.temporary", effects: groups.temporary },
      { kind: "passive", label: "WWN.Effect.passive", effects: groups.passive },
      { kind: "inactive", label: "WWN.Effect.inactive", effects: groups.inactive }
    ],
    effectKeys: EFFECT_KEYS.map(([key, label]) => ({ key, label }))
  };
}
