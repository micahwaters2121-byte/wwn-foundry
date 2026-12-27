/**
 * The GM tools window: a reference screen, sandbox generators, treasure, the
 * quick creature builder and factions, one tab each.
 */
import { nameTabs } from "../look.mjs";
import { ACTION_TYPES, COMBAT_ACTIONS } from "../combat/actions.mjs";
import { FactionTurnApp, factionTurnState } from "../faction/turn-app.mjs";
import { gmOnly } from "../secrecy.mjs";
import { npcAverageHp, npcHpFormula, scaleHitDice, variantsOf } from "../rules/generators.mjs";
import { allowedOptions } from "../rules/origins.mjs";
import { ensureFolder, escapeHtml, gatherFlagged, gatherType } from "./content.mjs";
import {
  gatherGenerators, gatherNameTables, generate, generatorChoices, rollName, rollSection, saveJournal, writeUp
} from "./generate.mjs";
import { HAZARD_DEFAULTS, HAZARD_ROLLS, hazardsContext } from "./hazards.mjs";
import { BLANK_STAT, createNpc, gatherTemplates, statFrom } from "./npc-builder.mjs";
import { GRADES, MAGIC_CATEGORIES, gatherTreasure, generateTreasure, magicItem, placeTreasure } from "./treasure.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const SYSTEM = "wwn-auto";
const PINS = "gmScreenPins";
const TABS = [
  { id: "screen", icon: "fa-solid fa-book-open" },
  { id: "generate", icon: "fa-solid fa-map-location-dot" },
  { id: "treasure", icon: "fa-solid fa-coins" },
  { id: "npc", icon: "fa-solid fa-dragon" },
  { id: "hazards", icon: "fa-solid fa-triangle-exclamation" },
  { id: "factions", icon: "fa-solid fa-chess-rook" }
];
const PINNABLE = ["JournalEntry", "JournalEntryPage", "RollTable"];

const L = (key, data) => (data ? game.i18n.format(`WWN.GM.${key}`, data) : game.i18n.localize(`WWN.GM.${key}`));

export function registerGmScreenSetting() {
  game.settings.register(SYSTEM, PINS, { scope: "world", config: false, type: Array, default: [] });
}

export class GmTools extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "wwn-gm-tools",
    classes: ["wwn-auto", "wwn-builder", "wwn-gm", "wwn-rail"],
    position: { width: 908, height: 700 },
    window: { title: "WWN.GM.title", icon: "fa-solid fa-hat-wizard", resizable: true },
    actions: {
      openTab: GmTools.#onOpenTab,
      showPage: GmTools.#onShowPage,
      rollTable: GmTools.#onRollTable,
      unpin: GmTools.#onUnpin,
      pickKind: GmTools.#onPickKind,
      generate: GmTools.#onGenerate,
      rerollSection: GmTools.#onRerollSection,
      dropSection: GmTools.#onDropSection,
      rollName: GmTools.#onRollName,
      saveJournal: GmTools.#onSaveJournal,
      sendToNpc: GmTools.#onSendToNpc,
      rollTreasure: GmTools.#onRollTreasure,
      addMagic: GmTools.#onAddMagic,
      dropLoot: GmTools.#onDropLoot,
      placeTreasure: GmTools.#onPlaceTreasure,
      rollDetails: GmTools.#onRollDetails,
      createNpc: GmTools.#onCreateNpc,
      rollHazard: GmTools.#onRollHazard,
      openTurn: GmTools.#onOpenTurn,
      newFaction: GmTools.#onNewFaction,
      openActor: GmTools.#onOpenActor
    }
  };

  static PARTS = {
    body: { template: "systems/wwn-auto/templates/gm/tools.hbs", scrollable: [".gm-main", ".gm-side"] }
  };

  tab = "screen";
  page = "checks";
  rolled = {};
  gen = { kind: "ruin", variant: "", name: "", rolledName: "", culture: "", sections: [] };
  loot = { site: "", formula: "", trove: "", count: "", share: "0.5", grade: "Minor", curses: false, category: "elixir", name: "", result: null };
  npc = { template: "", weapon: "", name: "", rollHp: true, details: "npc", variant: "", sections: [], stat: { ...BLANK_STAT } };

  hazard = { ...HAZARD_DEFAULTS };

  /** Open the window on a tab, or switch the one already open. */
  static open(tab) {
    if (!game.user.isGM) return null;
    const app = foundry.applications.instances.get("wwn-gm-tools") ?? new GmTools();
    if (TABS.some(t => t.id === tab)) app.tab = tab;
    return app.render({ force: true });
  }

  async _prepareContext() {
    this.tables ??= await gatherGenerators();
    return {
      tabs: TABS.map(t => ({ ...t, label: `WWN.GM.tab.${t.id}`, active: t.id === this.tab })),
      [this.tab]: await this[`_${this.tab}Context`]()
    };
  }

  /* ---------- Reference screen ---------- */

  async _screenPages() {
    if (this._pages) return this._pages;
    const pages = [];
    const tables = [];
    const addJournal = (journal, pinned) => {
      for (const p of journal?.pages?.contents ?? []) if (p.type === "text") pages.push({ id: p.uuid, name: p.name, pinned });
    };
    const journals = await gatherFlagged("JournalEntry", "gmScreen");
    for (const j of journals.sort((a, b) => (a.flag.order ?? 0) - (b.flag.order ?? 0))) addJournal(await fromUuid(j.uuid));
    const flagged = await gatherFlagged("RollTable", "gmScreen");
    for (const t of flagged.sort((a, b) => (a.flag.order ?? 0) - (b.flag.order ?? 0))) tables.push({ uuid: t.uuid, name: t.flag.label ?? t.name });
    // The content module's Instinct tables carry their own flag.
    const instinct = (await gatherFlagged("RollTable", "toolTable")).filter(t => t.flag === "instinct");
    for (const t of instinct.sort((a, b) => a.name.localeCompare(b.name))) tables.push({ uuid: t.uuid, name: t.name });
    for (const uuid of game.settings.get(SYSTEM, PINS)) {
      const doc = await fromUuid(uuid);
      if (doc?.documentName === "JournalEntry") addJournal(doc, uuid);
      else if (doc?.documentName === "JournalEntryPage") pages.push({ id: uuid, name: doc.name, pinned: uuid });
      else if (doc?.documentName === "RollTable") tables.push({ uuid, name: doc.name, pinned: uuid });
    }
    return this._pages = { pages, tables };
  }

  async _screenContext() {
    const { pages, tables } = await this._screenPages();
    const builtIn = ["checks", "combat"].map(id => ({ id, name: L(`screen.${id}`) }));
    const all = [...builtIn, ...pages];
    if (!all.some(p => p.id === this.page)) this.page = "checks";
    const context = {
      pages: all.map(p => ({ ...p, active: p.id === this.page })),
      tables: tables.map(t => ({ ...t, result: this.rolled[t.uuid] })),
      checks: this.page === "checks", combat: this.page === "combat"
    };
    if (context.checks) {
      context.difficulties = Object.entries(CONFIG.WWN.difficulties).filter(([k]) => k).map(([, label]) => label);
      context.saves = Object.values(CONFIG.WWN.saves);
    } else if (context.combat) {
      context.actionGroups = ACTION_TYPES.map(type => ({
        label: `WWN.Combat.type.${type}`,
        actions: COMBAT_ACTIONS.filter(a => a.type === type).map(a => ({ name: `WWN.Combat.${a.id}.name`, desc: `WWN.Combat.${a.id}.desc` }))
      }));
    } else {
      const page = await fromUuid(this.page);
      context.html = await foundry.applications.ux.TextEditor.implementation.enrichHTML(page?.text?.content ?? "", { relativeTo: page, secrets: true });
    }
    return context;
  }

  /* ---------- Other tabs ---------- */

  async _generateContext() {
    const kinds = generatorChoices(this.tables);
    const current = kinds.find(k => k.kind === this.gen.kind);
    if (current.variants.length && !current.variants.includes(this.gen.variant)) this.gen.variant = current.variants[0];
    this.names ??= await gatherNameTables();
    return {
      ...this.gen, available: current.available, variants: current.variants,
      kinds: kinds.map(k => ({ ...k, label: `WWN.GM.kind.${k.kind}`, selected: k.kind === this.gen.kind })),
      isNpc: this.gen.kind === "npc", cultures: this.names.map(c => c.culture),
      rows: this._sectionRows(this.gen.sections)
    };
  }

  _sectionRows(sections) {
    return sections.map((s, index) => ({
      index, label: s.label, results: s.results.map(r => ({
        text: r.text, description: r.description,
        parts: Object.entries(r.tag ?? {}).filter(([, v]) => v?.length).map(([k, v]) => ({ label: `WWN.GM.tag.${k}`, text: v.join("; ") }))
      }))
    }));
  }

  async _loadTreasure() {
    if (this.treasure) return this.treasure;
    this.treasure = await gatherTreasure(this.tables);
    this.loot.site ||= this.treasure.sites[0] ?? "";
    this.loot.trove ||= this.treasure.troves[0] ?? "";
    return this.treasure;
  }

  async _treasureContext() {
    const content = await this._loadTreasure();
    const { result } = this.loot;
    return {
      ...this.loot, sites: content.sites, troves: content.troves,
      noContent: !content.sites.length && !content.items.length,
      grades: Object.fromEntries(GRADES.map(g => [g, `WWN.GM.grade.${g}`])),
      shares: { 0: "WWN.GM.share.none", 0.25: "WWN.GM.share.quarter", 0.5: "WWN.GM.share.half", 0.75: "WWN.GM.share.most" },
      categories: Object.fromEntries(MAGIC_CATEGORIES.map(c => [c, `WWN.GM.magic.${c}`])),
      rows: result?.rows.map(r => ({ ...r, valueText: r.value?.toLocaleString(game.i18n.lang), kindLabel: r.kind === "valuable" ? "WWN.GM.treasure.valuable" : `WWN.GM.magic.${r.kind}` })),
      total: (result ? result.coin + result.rows.reduce((sum, r) => sum + (r.value ?? 0), 0) : 0).toLocaleString(game.i18n.lang)
    };
  }

  async _npcContext() {
    this.templates ??= await gatherTemplates();
    this.weapons ??= allowedOptions(await gatherType("weapon", ["system.option"]), game.settings.get("wwn-auto", "optionalContent")).filter(w => w.name);
    const groups = [...new Set(this.templates.map(t => t.flag.group ?? ""))].map(label => ({
      label, templates: this.templates.filter(t => (t.flag.group ?? "") === label)
        .map(t => ({ uuid: t.uuid, name: t.name, selected: t.uuid === this.npc.template }))
    }));
    const { stat } = this.npc;
    const kinds = ["npc", "monster"].filter(k => this.tables.some(t => t.flag.kind === k));
    if (kinds.length && !kinds.includes(this.npc.details)) this.npc.details = kinds[0];
    const variants = variantsOf(this.tables, this.npc.details);
    if (variants.length && !variants.includes(this.npc.variant)) this.npc.variant = variants[0];
    return {
      ...this.npc, groups,
      weapons: this.weapons.map(w => ({ uuid: w.uuid, name: w.name, selected: w.uuid === this.npc.weapon })),
      hpNote: L("npc.hpNote", { formula: npcHpFormula(stat.hd), average: npcAverageHp(stat.hd) }),
      detailKinds: Object.fromEntries(kinds.map(k => [k, `WWN.GM.kind.${k}`])), hasDetails: kinds.length > 0, variants,
      rows: this._sectionRows(this.npc.sections)
    };
  }

  _hazardsContext() {
    return hazardsContext(this.hazard);
  }

  _factionsContext() {
    const turn = factionTurnState();
    return {
      turn, turnLabel: turn.active ? L("factions.resume", { number: turn.number }) : L("factions.start", { number: turn.number + 1 }),
      factions: game.actors.filter(a => a.type === "faction").map(f => ({
        id: f.id, name: f.name, img: f.img, sys: f.system,
        assets: f.items.filter(i => i.type === "asset").length
      }))
    };
  }

  /* ---------- Input ---------- */

  _onRender(context, options) {
    super._onRender(context, options);
    nameTabs(this);
    // Fields named "loot.site" write straight to this.loot.site.
    for (const el of this.element.querySelectorAll("[data-field]")) {
      el.addEventListener("change", () => {
        const value = el.type === "checkbox" ? el.checked : (el.type === "number" ? Number(el.value) || 0 : el.value);
        this.#setField(el.dataset.field, value);
      });
    }
    const drop = this.element.querySelector(".screen-drop");
    drop?.addEventListener("dragover", event => event.preventDefault());
    drop?.addEventListener("drop", event => this.#onDropPin(event));
  }

  async #setField(path, value) {
    if (path === "npc.stat.hd") this.npc.stat = scaleHitDice(this.npc.stat, value);
    else foundry.utils.setProperty(this, path, value);
    if (path === "npc.template") {
      const template = this.templates.find(t => t.uuid === value);
      this.npc.stat = statFrom(template?.system);
    }
    this.render();
  }

  async #onDropPin(event) {
    event.preventDefault();
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    if (!PINNABLE.includes(data?.type) || !data.uuid) return ui.notifications.warn(L("screen.cannotPin"));
    const pins = game.settings.get(SYSTEM, PINS);
    if (!pins.includes(data.uuid)) await game.settings.set(SYSTEM, PINS, [...pins, data.uuid]);
    this._pages = null;
    this.render();
  }

  static #onOpenTab(event, target) {
    this.tab = target.dataset.tab;
    this.render();
  }

  static #onShowPage(event, target) {
    this.page = target.dataset.page;
    this.render();
  }

  /** Roll a reference table: shown in the window and whispered to the GMs. */
  static async #onRollTable(event, target) {
    const table = await fromUuid(target.dataset.uuid);
    if (!table) return;
    const { roll, results } = await table.roll();
    const text = results.map(r => r.name || r.description).join(", ");
    this.rolled[target.dataset.uuid] = `${roll.total}: ${text}`;
    await ChatMessage.create({ flavor: escapeHtml(table.name), content: `<p>${escapeHtml(text)}</p>`, rolls: [roll], sound: CONFIG.sounds.dice, ...gmOnly() });
    this.render();
  }

  static async #onUnpin(event, target) {
    await game.settings.set(SYSTEM, PINS, game.settings.get(SYSTEM, PINS).filter(p => p !== target.dataset.uuid));
    this._pages = null;
    this.render();
  }

  static #onPickKind(event, target) {
    Object.assign(this.gen, { kind: target.dataset.kind, variant: "", name: "", rolledName: "", sections: [] });
    this.render();
  }

  static async #onGenerate() {
    this.gen.sections = await generate(this.tables, this.gen.kind, this.gen.variant);
    // A new person gets a new name, unless the GM typed one.
    if (this.gen.kind === "npc" && this.gen.name === this.gen.rolledName) await this.#rollGenName();
    this.render();
  }

  async #randomName() {
    const culture = this.names?.find(c => c.culture === this.gen.culture) ?? this.names?.[Math.floor(Math.random() * this.names.length)];
    return culture ? rollName(culture, "any") : "";
  }

  async #rollGenName() {
    this.gen.name = this.gen.rolledName = await this.#randomName();
  }

  static async #onRollName() {
    await this.#rollGenName();
    this.render();
  }

  /** The list a section button belongs to: the generator's or the creature builder's. */
  #sectionsFor(target) {
    return this[target.closest("[data-sections]").dataset.sections].sections;
  }

  static async #onRerollSection(event, target) {
    const sections = this.#sectionsFor(target);
    const i = Number(target.dataset.index);
    sections[i] = await rollSection({ uuid: sections[i].uuid, flag: sections[i].flag, name: sections[i].label });
    this.render();
  }

  static #onDropSection(event, target) {
    this.#sectionsFor(target).splice(Number(target.dataset.index), 1);
    this.render();
  }

  static async #onSaveJournal() {
    const { kind, variant, sections } = this.gen;
    if (!sections.length) return;
    const name = this.gen.name.trim() || L("generate.untitled", { kind: variant || L(`kind.${kind}`) });
    const journal = await saveJournal(kind, name, sections);
    journal?.sheet.render(true);
  }

  /** Carry a generated person over to the creature builder to give them a stat line. */
  static #onSendToNpc() {
    Object.assign(this.npc, { name: this.gen.name, sections: [...this.gen.sections] });
    this.tab = "npc";
    this.render();
  }

  static async #onRollTreasure() {
    const content = await this._loadTreasure();
    this.loot.result = await generateTreasure(content, { ...this.loot, share: Number(this.loot.share) });
    if (this.loot.result.missing) ui.notifications.warn(L("treasure.missing", { count: this.loot.result.missing }));
    this.render();
  }

  static async #onAddMagic() {
    const item = await magicItem(await this._loadTreasure(), this.loot.category, this.loot.grade, this.loot.curses);
    if (!item) return ui.notifications.warn(L("treasure.noneOfKind"));
    this.loot.result ??= { coin: 0, rows: [] };
    this.loot.result.rows.push(item);
    this.render();
  }

  static #onDropLoot(event, target) {
    this.loot.result.rows = this.loot.result.rows.filter(r => r.id !== target.dataset.id);
    this.render();
  }

  static async #onPlaceTreasure() {
    const { result } = this.loot;
    if (!result) return;
    const { pile, actor } = await placeTreasure(this.loot.name.trim() || L("treasure.defaultName"), result);
    this.loot.result = null;
    this.render();
    ui.notifications.info(L(pile ? "treasure.piled" : "treasure.savedActor"));
    actor?.sheet.render(true);
  }

  static async #onRollDetails() {
    this.npc.sections = await generate(this.tables, this.npc.details, this.npc.variant);
    this.render();
  }

  static async #onCreateNpc() {
    const n = this.npc;
    const actor = await createNpc({
      name: n.name.trim() || this.templates.find(t => t.uuid === n.template)?.name || L("npc.unnamed"),
      stat: n.stat, templateUuid: n.template, weaponUuid: n.weapon, rollHp: n.rollHp, notes: writeUp(n.sections)
    });
    actor?.sheet.render(true);
  }

  static #onRollHazard(event, target) {
    return HAZARD_ROLLS[target.dataset.hazard](this.hazard);
  }

  static #onOpenTurn() {
    new FactionTurnApp().render(true);
  }

  static async #onNewFaction() {
    const folder = await ensureFolder("Actor", L("folder.factions"));
    const actor = await CONFIG.Actor.documentClass.create({
      name: L("factions.newName"), type: "faction", img: "icons/svg/tower-flag.svg", folder: folder.id
    });
    actor?.sheet.render(true);
    this.render();
  }

  static #onOpenActor(event, target) {
    game.actors.get(target.dataset.id)?.sheet.render(true);
  }
}
