/**
 * The spell book: every spell and art a character knows. Spells are prepared
 * here; the character sheet lists only the prepared ones.
 */
import { floatTabs } from "../look.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

/** Spells grouped by level, each marked with whether it can be prepared now. */
export function spellShelves(spells, casting) {
  const full = !casting || casting.preparedCount >= casting.prepared;
  const levels = [...new Set(spells.map(s => s.system.level))].sort((a, b) => a - b);
  return levels.map(level => ({
    level,
    spells: spells.filter(s => s.system.level === level).sort((a, b) => a.name.localeCompare(b.name)).map(s => {
      const tooHigh = !casting || level > casting.maxLevel;
      return {
        id: s.id, name: s.name, img: s.img, tradition: s.system.tradition, prepared: s.system.prepared, tooHigh,
        // A prepared spell can always be put away again.
        locked: !s.system.prepared && (tooHigh || full)
      };
    })
  }));
}

export class WwnSpellBook extends HandlebarsApplicationMixin(ApplicationV2) {
  constructor(actor, options = {}) {
    super(options);
    this.actor = actor;
    this.page = "spells";
    this.selected = null;
    this.search = "";
  }

  static DEFAULT_OPTIONS = {
    id: "wwn-spellbook-{id}",
    classes: ["wwn-auto", "wwn-spellbook", "wwn-rail"],
    position: { width: 808, height: 620 },
    window: { icon: "fa-solid fa-book-sparkles", resizable: true },
    actions: {
      turnPage: WwnSpellBook.#onTurnPage,
      select: WwnSpellBook.#onSelect,
      prepare: WwnSpellBook.#onPrepare,
      clearPrepared: WwnSpellBook.#onClear,
      cast: WwnSpellBook.#onCast,
      useArt: WwnSpellBook.#onUseArt,
      openItem: WwnSpellBook.#onOpenItem,
      removeItem: WwnSpellBook.#onRemove,
      create: WwnSpellBook.#onCreate
    }
  };

  static PARTS = {
    body: { template: "systems/wwn-auto/templates/character/spellbook.hbs", scrollable: [".book-index", ".book-text"] }
  };

  /** One book per character. */
  static open(actor) {
    const open = Object.values(actor.apps).find(a => a instanceof WwnSpellBook);
    return (open ?? new WwnSpellBook(actor)).render({ force: true });
  }

  get title() {
    return game.i18n.format("WWN.Book.title", { name: this.actor.name });
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const { actor } = this;
    const spells = actor.items.filter(i => i.type === "spell");
    const arts = actor.items.filter(i => i.type === "art").sort((a, b) => a.name.localeCompare(b.name));
    if (!spells.length && arts.length && this.selected === null) this.page = "arts";
    const list = this.page === "spells" ? spells : arts;
    const item = list.find(i => i.id === this.selected) ?? null;
    const casting = actor.system.casting;
    const traditions = [...new Set(arts.map(a => a.system.tradition))].sort();
    return Object.assign(context, {
      actor, casting, editable: actor.isOwner, search: this.search,
      onSpells: this.page === "spells", spellCount: spells.length, artCount: arts.length,
      over: casting && casting.preparedCount > casting.prepared,
      shelves: spellShelves(spells, casting),
      artShelves: traditions.map(tradition => ({
        tradition, arts: arts.filter(a => a.system.tradition === tradition).map(a => ({
          id: a.id, name: a.name, img: a.img, effort: a.system.effort === "none" ? "" : `WWN.Effort.${a.system.effort}`
        }))
      })),
      // One pool per tradition; an unnamed pool is simply "Effort".
      pools: (actor.system.effortPools ?? []).map(p => ({ ...p, label: p.label || game.i18n.localize("WWN.Effort.label") })),
      selected: this.selected,
      item: item && {
        id: item.id, name: item.name, img: item.img, isSpell: item.type === "spell", system: item.system,
        saveLabel: item.system.save ? CONFIG.WWN.saves[item.system.save] : "",
        effort: item.type === "art" ? CONFIG.WWN.effortCosts[item.system.effort] : "",
        html: await foundry.applications.ux.TextEditor.implementation.enrichHTML(
          item.system.description || `<p>${game.i18n.localize("WWN.NoDescription")}</p>`,
          { relativeTo: item, rollData: actor.getRollData(), secrets: item.isOwner })
      }
    });
  }

  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    // Re-render with the actor, so casting or resting shows at once.
    this.actor.apps[this.id] = this;
  }

  _onClose(options) {
    super._onClose(options);
    delete this.actor.apps[this.id];
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    floatTabs(this);
    const input = this.element.querySelector(".book-search input");
    const filter = () => {
      this.search = input.value;
      const needle = input.value.trim().toLowerCase();
      for (const row of this.element.querySelectorAll(".book-entry")) {
        row.hidden = !!needle && !row.querySelector(".name").textContent.toLowerCase().includes(needle);
      }
      for (const shelf of this.element.querySelectorAll(".book-shelf")) {
        shelf.hidden = !shelf.querySelector(".book-entry:not([hidden])");
      }
    };
    input?.addEventListener("input", filter);
    if (input) filter();
    // Spells and arts dropped here from a compendium are added to the book.
    if (this.actor.isOwner && !this._dropBound) {
      this._dropBound = true;
      this.element.addEventListener("dragover", event => event.preventDefault());
      this.element.addEventListener("drop", event => this.#onDrop(event));
    }
  }

  async #onDrop(event) {
    event.preventDefault();
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    const item = data?.type === "Item" ? await fromUuid(data.uuid) : null;
    if (!["spell", "art"].includes(item?.type) || item.parent === this.actor) return;
    const source = item.toObject();
    if (item.type === "spell") source.system.prepared = false;
    if (item.pack) source._stats = { ...source._stats, compendiumSource: item.uuid };
    const [created] = await this.actor.createEmbeddedDocuments("Item", [source]);
    this.page = item.type === "spell" ? "spells" : "arts";
    this.selected = created?.id ?? null;
    this.render();
  }

  #item(target) {
    return this.actor.items.get(target.closest("[data-item-id]")?.dataset.itemId);
  }

  static #onTurnPage(event, target) {
    this.page = target.dataset.page;
    this.selected = null;
    // "" keeps an empty spell page from flipping back to arts.
    if (this.page === "spells") this.selected = "";
    this.render();
  }

  static #onSelect(event, target) {
    this.selected = target.closest("[data-item-id]").dataset.itemId;
    this.render();
  }

  static #onPrepare(event, target) {
    const spell = this.#item(target);
    if (!spell || !this.actor.isOwner) return null;
    const casting = this.actor.system.casting;
    if (!spell.system.prepared) {
      if (!casting || spell.system.level > casting.maxLevel) {
        this.render();
        return ui.notifications.warn(game.i18n.format("WWN.Spell.tooHigh", { name: spell.name, level: casting?.maxLevel ?? 0 }));
      }
      if (casting.preparedCount >= casting.prepared) {
        this.render();
        return ui.notifications.warn(game.i18n.format("WWN.Book.full", { max: casting.prepared }));
      }
    }
    return spell.update({ "system.prepared": !spell.system.prepared });
  }

  static #onClear() {
    const updates = this.actor.items.filter(i => i.type === "spell" && i.system.prepared).map(i => ({ _id: i.id, "system.prepared": false }));
    return updates.length ? this.actor.updateEmbeddedDocuments("Item", updates) : null;
  }

  static #onCast(event, target) {
    return this.actor.castSpell(this.#item(target)?.id);
  }

  static #onUseArt(event, target) {
    return this.actor.useArt(this.#item(target)?.id);
  }

  static #onOpenItem(event, target) {
    this.#item(target)?.sheet.render(true);
  }

  static async #onRemove(event, target) {
    const item = this.#item(target);
    if (!item) return;
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: game.i18n.format("WWN.Item.deleteTitle", { name: item.name }) },
      content: `<div class="wwn-auto wwn-dialog"><p>${game.i18n.format("WWN.Item.deleteConfirm", { name: foundry.utils.escapeHTML(item.name) })}</p></div>`
    });
    if (ok) await item.delete();
  }

  static async #onCreate() {
    const type = this.page === "spells" ? "spell" : "art";
    const name = game.i18n.format("WWN.Item.new", { type: game.i18n.localize(`TYPES.Item.${type}`) });
    const [item] = await this.actor.createEmbeddedDocuments("Item", [{ name, type }]);
    this.selected = item?.id ?? null;
    item?.sheet.render(true);
    this.render();
  }
}
