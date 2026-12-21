/**
 * Lets the GM browse every effect or sound registered with Sequencer (JB2A,
 * PSFX, BLFX and the rest), preview it, and pick one for an item, instead of
 * typing a database key.
 */
import { databaseIndex } from "./bridge.mjs";
import { filterEntries, packNames } from "./discovery.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const SYSTEM = "wwn-auto";

export class AnimationPicker extends HandlebarsApplicationMixin(ApplicationV2) {
  /**
   * @param {Item} item
   * @param {"file"|"sound"} field   which animation flag to set
   */
  constructor(item, field, options = {}) {
    super(options);
    this.item = item;
    this.field = field;
    this.query = "";
    this.pack = "";
    this.selected = item.flags?.[SYSTEM]?.animation?.[field] ?? "";
  }

  static DEFAULT_OPTIONS = {
    classes: ["wwn-auto", "wwn-app", "animation-picker"],
    position: { width: 620, height: 640 },
    window: { resizable: true, icon: "fa-solid fa-wand-magic-sparkles" },
    actions: {
      choose: AnimationPicker.#onChoose,
      select: AnimationPicker.#onSelect,
      clear: AnimationPicker.#onClear,
      browseFiles: AnimationPicker.#onBrowseFiles
    }
  };

  static PARTS = { body: { template: "systems/wwn-auto/templates/apps/animation-picker.hbs" } };

  get title() {
    const what = game.i18n.localize(this.field === "sound" ? "WWN.Animation.sound" : "WWN.Animation.file");
    return `${what}: ${this.item.name}`;
  }

  get isSound() {
    return this.field === "sound";
  }

  get paths() {
    const index = databaseIndex();
    return this.isSound ? index.sounds : index.effects;
  }

  async _prepareContext() {
    const sequencer = !!(game.modules.get("sequencer")?.active && globalThis.Sequencer?.Database);
    return {
      sequencer,
      isSound: this.isSound,
      query: this.query,
      packs: packNames(this.paths).map(p => ({ value: p, label: p, selected: p === this.pack })),
      selected: this.selected
    };
  }

  _onRender(context, options) {
    super._onRender(context, options);
    const search = this.element.querySelector("input[name=query]");
    const pack = this.element.querySelector("select[name=pack]");
    let timer;
    search?.addEventListener("input", () => {
      clearTimeout(timer);
      timer = setTimeout(() => { this.query = search.value; this.#renderResults(); }, 150);
    });
    pack?.addEventListener("change", () => { this.pack = pack.value; this.#renderResults(); });
    this.#renderResults();
    this.#renderPreview();
  }

  /** The result list is redrawn by hand so typing in the search box keeps focus. */
  #renderResults() {
    const list = this.element.querySelector(".picker-results");
    const count = this.element.querySelector(".picker-count");
    if (!list) return;
    const { total, paths } = filterEntries(this.paths, this.query, this.pack);
    list.replaceChildren(...paths.map(path => {
      const li = document.createElement("li");
      li.className = `picker-row${path === this.selected ? " selected" : ""}`;
      li.dataset.action = "select";
      li.dataset.path = path;
      li.textContent = path;
      return li;
    }));
    if (count) count.textContent = game.i18n.format("WWN.Animation.picker.count", { shown: paths.length, total });
  }

  #renderPreview() {
    const box = this.element.querySelector(".picker-preview");
    if (!box) return;
    const file = databaseIndex().files.get(this.selected) ?? (this.selected.includes("/") ? this.selected : "");
    box.replaceChildren();
    const label = this.element.querySelector(".picker-selected");
    if (label) label.textContent = this.selected || game.i18n.localize("WWN.Animation.automatic");
    if (!file) return;
    const media = document.createElement(this.isSound ? "audio" : "video");
    media.src = file;
    media.controls = this.isSound;
    if (!this.isSound) Object.assign(media, { autoplay: true, loop: true, muted: true });
    box.append(media);
  }

  static #onSelect(event, target) {
    this.selected = target.dataset.path;
    this.element.querySelectorAll(".picker-row.selected").forEach(el => el.classList.remove("selected"));
    target.classList.add("selected");
    this.#renderPreview();
  }

  static async #onChoose() {
    await this.item.setFlag(SYSTEM, `animation.${this.field}`, this.selected);
    this.close();
  }

  static async #onClear() {
    await this.item.unsetFlag(SYSTEM, `animation.${this.field}`);
    this.close();
  }

  static #onBrowseFiles() {
    const FP = foundry.applications.apps.FilePicker.implementation;
    new FP({
      type: this.isSound ? "audio" : "imagevideo",
      current: this.selected.includes("/") ? this.selected : "",
      callback: path => { this.selected = path; this.#renderPreview(); }
    }).browse();
  }
}
