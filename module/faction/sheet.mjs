import { WwnActorSheet } from "../sheets/base-actor-sheet.mjs";
import {
  ASSET_CATEGORIES, FACTION_SIZES, FACTION_STATS, FACTION_TRAITS, GOAL_METRICS, MAGIC_RATINGS, assetPurchase, factionMaxHp
} from "../rules/factions.mjs";
import { copyData, gatherType } from "../gm/content.mjs";
import { assetsOf, baseData, factionView } from "./ops.mjs";
import { FactionTurnApp } from "./turn-app.mjs";

const L = key => game.i18n.localize(`WWN.Faction.${key}`);
const options = (group, ids) => Object.fromEntries(ids.map(id => [id, `WWN.Faction.${group}.${id}`]));
const PATH = "systems/wwn-auto/templates/faction";

/** Extra context for the asset, faction tag and faction goal item sheets. */
export function factionItemContext(item) {
  if (!["asset", "factionTag", "factionGoal"].includes(item.type)) return null;
  return {
    categories: options("category", ASSET_CATEGORIES),
    magic: options("magicRating", MAGIC_RATINGS),
    stats: { "": "WWN.Faction.noStat", ...options("stat", FACTION_STATS) },
    metrics: options("metric", GOAL_METRICS),
    traits: options("trait", FACTION_TRAITS),
    chosenTraits: [...(item.system.traits ?? [])]
  };
}

export class WwnFactionSheet extends WwnActorSheet {
  static DEFAULT_OPTIONS = {
    classes: ["faction"],
    position: { width: 900, height: 780 },
    actions: {
      createAsset: WwnFactionSheet.#onCreateAsset,
      toggleAsset: WwnFactionSheet.#onToggleAsset,
      openTurn: WwnFactionSheet.#onOpenTurn,
      setUp: WwnFactionSheet.#onSetUp
    }
  };

  static PARTS = {
    sheet: { template: `${PATH}/sheet.hbs`, scrollable: [".frame-body", ".sheet-side"] }
  };

  async _prepareContext(opts) {
    const context = await super._prepareContext(opts);
    const s = this.document.system;
    const items = [...this.document.items];
    const summary = async i => this._enrich(i.system.description || `<p>${game.i18n.localize("WWN.NoDescription")}</p>`);
    context.summaries = {};
    for (const i of items) context.summaries[i.id] = await summary(i);
    context.expanded = Object.fromEntries([...(this._expanded ?? [])].map(id => [id, true]));
    context.hpPct = Math.min(100, Math.round(s.hp.value / Math.max(1, s.hp.max) * 100));
    context.stats = FACTION_STATS.map(key => ({ key, label: `WWN.Faction.stat.${key}`, value: s[key] }));
    context.magicOptions = options("magicRating", MAGIC_RATINGS);
    context.metricOptions = options("metric", GOAL_METRICS);
    context.groups = ASSET_CATEGORIES.map(category => {
      const assets = items.filter(i => i.type === "asset" && i.system.category === category)
        .sort((a, b) => a.system.rating - b.system.rating || a.name.localeCompare(b.name)).map(a => {
          const x = a.system.attack;
          return {
            id: a.id, name: a.name, img: a.img, system: a.system,
            attack: x.stat ? `${L(`short.${x.stat}`)}/${x.against ? L(`short.${x.against}`) : "?"} ${x.damage || L("special")}` : "\u2014",
            counter: a.system.counter || "\u2014"
          };
        });
      const limit = s[category];
      return { category, label: `WWN.Faction.category.${category}`, assets, limit, over: limit !== undefined && assets.length > limit };
    });
    context.tags = items.filter(i => i.type === "factionTag");
    context.isNew = !items.some(i => i.type === "asset");
    context.goalPct = Math.min(100, Math.round(s.goal.progress / s.goal.target * 100));
    context.goalHtml = await this._enrich(s.goal.description);
    context.enrichedNotes = await this._enrich(s.notes);
    return context;
  }

  static async #onCreateAsset(event, target) {
    const { category } = target.dataset;
    const data = category === "base"
      ? baseData(this.document.system.headquarters, 1)
      : { name: game.i18n.format("WWN.Item.new", { type: game.i18n.localize("TYPES.Item.asset") }), type: "asset",
          system: { category, location: this.document.system.headquarters } };
    const [item] = await this.document.createEmbeddedDocuments("Item", [data]);
    item?.sheet.render(true);
  }

  static #onToggleAsset(event, target) {
    const item = this._itemFromEvent(target);
    const field = `system.${target.dataset.field}`;
    return item?.update({ [field]: !foundry.utils.getProperty(item, field) });
  }

  static #onOpenTurn() {
    if (game.user.isGM) new FactionTurnApp().render(true);
  }

  /** Suggest starting numbers and assets for a faction's size. */
  static async #onSetUp() {
    const select = (name, entries, chosen) => `<select name="${name}">${entries.map(([v, label]) =>
      `<option value="${v}"${v === chosen ? " selected" : ""}>${game.i18n.localize(label)}</option>`).join("")}</select>`;
    const stats = Object.entries(options("stat", FACTION_STATS));
    const choice = await foundry.applications.api.DialogV2.prompt({
      window: { title: L("setUp.title") },
      content: `<div class="wwn-auto wwn-dialog">
        <p class="hint">${L("setUp.hint")}</p>
        <label>${L("setUp.size")} ${select("size", Object.keys(FACTION_SIZES).map(k => [k, `WWN.Faction.setUp.${k}`]), "small")}</label>
        <label>${L("setUp.best")} ${select("best", stats, "force")}</label>
        <label>${L("setUp.second")} ${select("second", stats, "cunning")}</label>
        <label>${L("setUp.assets")} <input type="checkbox" name="assets" checked></label>
      </div>`,
      rejectClose: false,
      ok: { label: L("setUp.apply"), callback: (e, button) => {
        const f = button.form.elements;
        return { size: f.size.value, best: f.best.value, second: f.second.value, assets: f.assets.checked };
      } }
    });
    if (!choice) return;
    if (choice.best === choice.second) return ui.notifications.warn(L("setUp.different"));
    await setUpFaction(this.document, choice);
  }
}

/** Give a faction starting attributes, its headquarters base and random assets it qualifies for. */
export async function setUpFaction(faction, { size, best, second, assets = true }) {
  const plan = FACTION_SIZES[size];
  const worst = FACTION_STATS.find(k => k !== best && k !== second);
  const stats = { [best]: plan.best, [second]: plan.second, [worst]: plan.worst };
  const hp = factionMaxHp(stats);
  await faction.update({ system: { ...stats, hp: { value: hp } } });
  const items = [];
  if (!assetsOf(faction).some(a => a.system.primary)) items.push(baseData(faction.system.headquarters, hp, { primary: true }));
  if (assets) {
    const catalogue = await gatherType("asset", ["system.category", "system.rating", "system.cost", "system.magic"]);
    // Starting assets are given, not bought, so Treasure is no limit.
    const view = { ...factionView(faction), treasure: Infinity };
    const pick = (categories, count) => {
      const pool = catalogue.filter(a => categories.includes(a.system.category) && assetPurchase(a.system, view).ok);
      for (let i = 0; i < count && pool.length; i++) items.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
    };
    pick([best], plan.primaryAssets);
    pick([second, worst], plan.otherAssets);
  }
  const data = [];
  for (const i of items) {
    const d = i.uuid ? await copyData(i.uuid) : i;
    if (i.uuid) Object.assign(d.system, { location: faction.system.headquarters, stealth: !!d.system.startsStealthed });
    data.push(d);
  }
  return faction.createEmbeddedDocuments("Item", data);
}
