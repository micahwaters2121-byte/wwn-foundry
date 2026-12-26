/**
 * The crafting menu: pick what to make, see its cost, time and check, and start
 * it as a project on the character sheet.
 */
import { gatherItems } from "../builder/builder-app.mjs";
import {
  MAGIC_TYPES, maintenanceScore, maintenanceUsed, modificationCraft, modificationFits, MONTH, payFromPurse, planAlchemy, planCustom, planLearn, planMagic, planModification, planMundane,
  planResearch, UNUSUAL_DIFFICULTIES
} from "../rules/projects.mjs";
import { PROJECT_KINDS, getList } from "./data.mjs";
import { spellLists } from "../rules/spellcasting.mjs";
import { artisanLevel, silver, startProject, timeText } from "./projects.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const SYSTEM = "wwn-auto";

const DEFAULTS = {
  kind: "mundane", pay: true,
  sourceUuid: "", quantity: 1, size: "crafted", masterwork: false, unusual: "", rushed: false, assistant: false,
  magicFrom: "list", magicUuid: "", baseUuid: "", magicName: "", description: "", magicType: "single", tier: 0, doses: 1, magicBonus: 0, apprentice: false,
  targetId: "", modUuid: null, modName: "", modCraft: 1, modSalvage: 1, modCost: 5000, modAssistant: false, fullTime: false, saveSalvage: false,
  spellUuid: "", workUuid: "",
  researchName: "", researchLevel: 1, researchTradition: "", researchText: "", hasLab: false, doubleMaterials: false, researchApprentice: false, specialist: false,
  customName: "", customDays: 7, customSkill: "", customDifficulty: "", customUuid: ""
};
const NUMBERS = ["quantity", "tier", "doses", "magicBonus", "modCraft", "modSalvage", "modCost", "researchLevel", "customDays"];
const KIND_ICONS = {
  mundane: "fa-hammer", magic: "fa-hat-wizard", modification: "fa-screwdriver-wrench", learn: "fa-book-open",
  research: "fa-flask", alchemy: "fa-mortar-pestle", custom: "fa-hourglass-half"
};

const choices = (values, label) => Object.fromEntries(values.map(v => [v, label(v)]));
const loc = (key, data) => data ? game.i18n.format(key, data) : game.i18n.localize(key);

/** A sensible crafting time for an item, from its type and category. The player can change it. */
export function guessSize(item) {
  if (item.type === "armor") return item.system?.category === "light" || item.system?.category === "shield" ? "crafted" : "major";
  // Knives and spears are an hour's work, blunt weapons a day's, and large blades a week's (p.58).
  if (item.type === "weapon" && /\b(knife|knives|daggers?|stiletto|darts?|javelins?)\b|spear/i.test(item.name ?? "")) return "simple";
  if (item.type === "weapon" && /\b(club|mace|hammer|staff|flail|maul)\b|warhammer/i.test(item.name ?? "")) return "crafted";
  if (item.type === "weapon") return Number(item.system?.cost) >= 10 ? "major" : "crafted";
  return Number(item.system?.cost) > 5 ? "crafted" : "simple";
}

/** Which row of the creation rules a listed magic item belongs to. The player can change it. */
export function guessMagicType({ category = "", creation = {} } = {}) {
  if (category === "elixir") return "single";
  const cost = Number(creation?.cost) || 0;
  if (cost >= 250000) return "powerful";
  if (cost >= 50000) return "significant";
  return category === "device" ? "charged" : "minor";
}

export class WwnCrafting extends HandlebarsApplicationMixin(ApplicationV2) {
  constructor(actor, options = {}) {
    super(options);
    this.actor = actor;
    // Not `form`: ApplicationV2 has a read-only property of that name.
    this.choices = { ...DEFAULTS, kind: options.kind ?? DEFAULTS.kind };
    this.content = null;
  }

  static DEFAULT_OPTIONS = {
    id: "wwn-crafting-{id}",
    tag: "form",
    classes: ["wwn-auto", "wwn-crafting"],
    position: { width: 720, height: 600 },
    window: { icon: "fa-solid fa-hammer", resizable: true },
    form: { handler: WwnCrafting.#onChange, submitOnChange: true, closeOnSubmit: false },
    actions: { pickKind: WwnCrafting.#onPickKind, start: WwnCrafting.#onStart }
  };

  static PARTS = {
    body: { template: "systems/wwn-auto/templates/character/crafting.hbs", scrollable: [".craft-form"] }
  };

  get title() {
    return loc("WWN.Craft.title", { name: this.actor.name });
  }

  async #load() {
    if (this.content) return;
    const [weapons, armor, gear, spells, arts] = await Promise.all(["weapon", "armor", "gear", "spell", "art"].map(t => gatherItems(t)));
    // Flags aren't in the shared index, so ask for them once here.
    const flags = new Map();
    for (const pack of game.packs) {
      if (pack.documentName !== "Item") continue;
      const index = await pack.getIndex({ fields: [`flags.${SYSTEM}`, "system.cost", "system.perItem"] });
      for (const e of index) flags.set(e.uuid, { flags: e.flags?.[SYSTEM] ?? {}, system: e.system });
    }
    const all = [...weapons, ...armor, ...gear].map(i => {
      const extra = flags.get(i.uuid);
      return { ...i, flags: extra?.flags ?? fromUuidSync(i.uuid)?.flags?.[SYSTEM] ?? {}, system: { ...i.system, ...extra?.system } };
    });
    this.content = {
      magic: all.filter(i => i.flags.magicItem && i.flags.magicItem.category !== "salvage"),
      mods: all.filter(i => i.flags.modification),
      works: all.filter(i => i.flags.alchemy),
      goods: all.filter(i => !i.flags.magicItem && !i.flags.modification && !i.flags.alchemy),
      spells, arts
    };
  }

  #skill(name) {
    return this.actor.items.find(i => i.type === "skill" && i.name.toLowerCase() === name)?.system.level ?? -1;
  }

  /** Fill in what the player has not chosen yet, so the summary always describes something real. */
  #settle() {
    const { choices: f, content: c } = this;
    const first = (list, key, value = "uuid") => {
      if (!list.some(i => i[value] === f[key])) f[key] = list[0]?.[value] ?? "";
    };
    first(c.goods, "sourceUuid");
    if (f.sourceUuid !== this._sizedFor) {
      this._sizedFor = f.sourceUuid;
      f.size = guessSize(c.goods.find(i => i.uuid === f.sourceUuid) ?? {});
    }
    first(c.magic, "magicUuid");
    if (!c.magic.length) f.magicFrom = "design";
    if (f.magicFrom === "list" && f.magicUuid !== this._typedFor) {
      this._typedFor = f.magicUuid;
      f.magicType = guessMagicType(c.magic.find(i => i.uuid === f.magicUuid)?.flags.magicItem);
    }
    first(c.works, "workUuid");
    if (f.kind === "alchemy" && !c.works.length) f.kind = DEFAULTS.kind;
    first(this.#learnable, "spellUuid");
    first(this.#targets, "targetId", "id");
    // Blank means the player's own design; null means nothing picked yet.
    const fitting = this.#mods;
    if (f.modUuid === null || (f.modUuid && !fitting.some(m => m.uuid === f.modUuid))) f.modUuid = fitting[0]?.uuid ?? "";
    f.tier = Math.min(f.tier, MAGIC_TYPES[f.magicType].cost.length - 1);
  }

  /** Spells the caster has the level for, in their traditions, and does not know yet. */
  get #learnable() {
    const max = this.actor.system.casting?.maxLevel ?? 0;
    const known = new Set(this.actor.items.filter(i => i.type === "spell").map(i => i.name.toLowerCase()));
    const systems = type => this.actor.items.filter(i => i.type === type).map(i => i.system);
    const traditions = spellLists(systems("class"), systems("focus"));
    return this.content.spells.filter(s => {
      const t = String(s.system.tradition ?? "").toLowerCase();
      return Number(s.system.level) <= max && !known.has(s.name.toLowerCase()) && (!traditions.size || !t || traditions.has(t));
    });
  }

  get #targets() {
    return this.actor.items.filter(i => ["weapon", "armor", "gear"].includes(i.type)).map(i => ({ id: i.id, name: i.name }));
  }

  /** Listed modifications that suit the chosen item. */
  get #mods() {
    const item = this.actor.items.get(this.choices.targetId);
    return this.content.mods.filter(m => !item || modificationFits(m.flags.modification, item));
  }

  /** Whether an item's next modification is its first, counting one already being fitted. */
  #isFirstMod(id) {
    const fitted = this.actor.items.get(id)?.getFlag(SYSTEM, "modifications")?.length;
    return !fitted && !getList(this.actor, "projects").some(p => p.kind === "modification" && p.data.targetId === id && ["active", "paused"].includes(p.state));
  }

  /** An Artisan's second level saves a unit of salvage once a month. */
  #salvageSaverReady() {
    const last = this.actor.getFlag(SYSTEM, "salvageSaved");
    return artisanLevel(this.actor) >= 2 && (last == null || game.time.worldTime - last >= MONTH * 86400);
  }

  /** The plan for the current form: {name, kind, plan, data} or an error to show. */
  #draft() {
    const { choices: f, content: c } = this;
    const find = (list, uuid) => list.find(i => i.uuid === uuid);
    switch (f.kind) {
      case "mundane": {
        const item = find(c.goods, f.sourceUuid);
        if (!item) return { error: "WWN.Craft.error.noGoods" };
        const plan = planMundane({
          price: Number(item.system.cost) || 0, quantity: f.quantity, size: f.size, masterwork: f.masterwork,
          bundled: Number(item.system.perItem) > 1, unusual: Number(f.unusual) || null, rushed: f.rushed, assistant: f.assistant,
          artisan: artisanLevel(this.actor)
        });
        return { name: f.quantity > 1 ? `${item.name} ×${f.quantity}` : item.name, plan, data: { sourceUuid: item.uuid, quantity: f.quantity, masterwork: f.masterwork } };
      }
      case "magic": {
        const known = f.magicFrom === "list" ? find(c.magic, f.magicUuid) : null;
        const creation = known?.flags.magicItem.creation;
        const plan = planMagic({
          type: f.magicType, tier: f.tier, doses: f.doses, apprentice: f.apprentice,
          difficulty: Number(creation?.difficulty) || null, cost: Number(creation?.cost) || null
        });
        const name = known?.name ?? f.magicName.trim();
        const data = known ? { sourceUuid: known.uuid, doses: f.magicType === "single" ? f.doses : 1 }
          : { sourceUuid: f.baseUuid, doses: f.magicType === "single" ? f.doses : 1, magicBonus: f.magicBonus, description: f.description };
        return { name, plan, data, error: name ? null : "WWN.Craft.error.name" };
      }
      case "modification": {
        const mod = find(c.mods, f.modUuid);
        const info = mod?.flags.modification ?? { craft: f.modCraft, salvage: f.modSalvage, cost: f.modCost };
        const artisan = artisanLevel(this.actor);
        const firstMod = this.#isFirstMod(f.targetId);
        const saveSalvage = f.saveSalvage && this.#salvageSaverReady();
        const plan = planModification({
          craft: Number(info.craft) || 1, salvage: info.salvage, cost: Number(info.cost) || 0, assistant: f.modAssistant, fullTime: f.fullTime,
          artisan, first: firstMod, saveSalvage
        });
        const target = this.#targets.find(t => t.id === f.targetId);
        const modName = mod?.name ?? f.modName.trim();
        return {
          name: modName ? `${modName}: ${target?.name ?? ""}` : "", plan, saveSalvage,
          data: { targetId: f.targetId, modUuid: mod?.uuid ?? "", modName, noMaintenance: artisan >= 2 && firstMod },
          error: !target ? "WWN.Craft.error.target" : (modName ? null : "WWN.Craft.error.name"), craft: Number(info.craft) || 1
        };
      }
      case "learn": {
        const spell = find(this.#learnable, f.spellUuid);
        if (!spell) return { error: "WWN.Craft.error.noSpells" };
        return { name: spell.name, plan: planLearn({ level: Number(spell.system.level), magicSkill: this.#skill("magic") }), data: { sourceUuid: spell.uuid } };
      }
      case "alchemy": {
        const work = find(c.works, f.workUuid);
        return { name: work.name, plan: planAlchemy(work.flags.alchemy), data: { sourceUuid: work.uuid }, greater: !!work.flags.alchemy.greater };
      }
      case "research": {
        const plan = planResearch({
          level: f.researchLevel, hasLab: f.hasLab, doubleMaterials: f.doubleMaterials, apprentice: f.researchApprentice, specialist: f.specialist
        });
        const name = f.researchName.trim();
        const tooHigh = f.researchLevel > (this.actor.system.casting?.maxLevel ?? 0);
        return {
          name, plan, data: { level: f.researchLevel, tradition: f.researchTradition, description: f.researchText },
          error: tooHigh ? "WWN.Craft.error.tooHigh" : (name ? null : "WWN.Craft.error.name")
        };
      }
      default: {
        const art = find(c.arts, f.customUuid);
        const name = art?.name ?? f.customName.trim();
        return {
          name,
          plan: planCustom({ days: f.customDays, difficulty: Number(f.customDifficulty) || null, skill: f.customSkill || "Craft" }),
          data: art ? { sourceUuid: art.uuid } : {}, error: name ? null : "WWN.Craft.error.name"
        };
      }
    }
  }

  /** Reasons the book would not normally allow this. The GM may still say yes, so they only warn. */
  #warnings(draft) {
    const { choices: f, actor } = this;
    const has = (type, test) => actor.items.some(i => i.type === type && test(i));
    const artisan = artisanLevel(actor);
    const expert = has("class", i => i.system.archetype === "expert");
    const out = [];
    if (f.kind === "mundane" && f.masterwork && !artisan) out.push("WWN.Craft.warn.masterwork");
    if (f.kind === "magic" && !has("class", i => i.system.archetype === "mage" || i.system.spellcaster || i.system.effortSkill)) out.push("WWN.Craft.warn.mage");
    if (f.kind === "alchemy") {
      // The focus that teaches the skill opens the greater works at its second level.
      const taught = level => has("focus", i => i.system.bonusSkill.trim().toLowerCase() === "alchemy" && i.system.level >= level);
      if (this.#skill("alchemy") < 0) out.push("WWN.Craft.warn.alchemist");
      else if (draft.greater && !taught(2)) out.push("WWN.Craft.warn.greater");
    }
    if (f.kind === "modification") {
      const craft = this.#skill("craft");
      if (!artisan && !(expert && craft >= 1)) out.push("WWN.Craft.warn.expert");
      if (modificationCraft(craft, artisan) < (draft.craft ?? 1)) out.push("WWN.Craft.warn.craft");
      const m = this.#maintenance();
      if (m.used >= m.score && !draft.data.noMaintenance) out.push("WWN.Craft.warn.maintenance");
    }
    return out.map(k => loc(k));
  }

  #maintenance() {
    const { attributes } = this.actor.system;
    return {
      used: this.actor.items.reduce((n, i) => n + maintenanceUsed(i.getFlag(SYSTEM, "modifications")), 0),
      score: maintenanceScore({
        craft: this.#skill("craft"), intMod: attributes.int.mod, conMod: attributes.con.mod,
        expert: this.actor.items.some(i => i.type === "class" && i.system.archetype === "expert"),
        artisan: artisanLevel(this.actor)
      })
    };
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    await this.#load();
    this.#settle();
    const { choices: f, content: c, actor } = this;
    const draft = this.#draft();
    const p = draft.plan;
    const total = p ? p.materials + p.lab : 0;
    const known = f.magicFrom === "list" && c.magic.find(i => i.uuid === f.magicUuid);
    const named = list => Object.fromEntries(list.map(i => [i.uuid, i.name]));
    const priced = list => Object.fromEntries(list.map(i => [i.uuid, `${i.name} (${i.system.cost ?? 0} sp)`]));
    const type = t => c.goods.filter(i => i.type === t);
    const sp = n => `${silver(n).toLocaleString()} sp`;
    Object.assign(context, {
      actor, f, is: { [f.kind]: true },
      works: { lesser: named(c.works.filter(i => !i.flags.alchemy.greater)), greater: named(c.works.filter(i => i.flags.alchemy.greater)) },
      kinds: PROJECT_KINDS.filter(k => k !== "alchemy" || c.works.length).map(k => ({ id: k, icon: KIND_ICONS[k], label: `WWN.ProjectKind.${k}`, active: k === f.kind })),
      goods: ["weapon", "armor", "gear"].map(t => ({ label: `TYPES.Item.${t}`, items: priced(type(t)) })).filter(g => Object.keys(g.items).length),
      bases: named([...type("weapon"), ...type("armor")]),
      baseTakesBonus: !!f.baseUuid,
      quantities: choices([1, 2, 3, 4, 5, 6, 10, 12, 20], String),
      sizes: choices(["simple", "crafted", "major"], v => `WWN.Craft.size.${v}`),
      unusuals: { "": loc("WWN.Craft.usualWork"), ...choices(UNUSUAL_DIFFICULTIES, v => loc(`WWN.Craft.unusual.d${v}`)) },
      hasMagicList: c.magic.length > 0, fromList: !!known, magicItems: named(c.magic),
      magicTypes: choices(Object.keys(MAGIC_TYPES), v => `WWN.Craft.magicType.${v}`),
      tiers: !known?.flags?.magicItem.creation?.cost && MAGIC_TYPES[f.magicType].cost.length > 1
        ? MAGIC_TYPES[f.magicType].cost.map((cost, i) => ({ value: i, label: loc("WWN.Craft.tier", { cost: sp(cost), difficulty: MAGIC_TYPES[f.magicType].difficulty[i] }), selected: i === f.tier })) : null,
      single: f.magicType === "single",
      doses: { 1: loc("WWN.Craft.doses.one"), 2: loc("WWN.Craft.doses.two"), 4: loc("WWN.Craft.doses.four") },
      bonuses: { 0: loc("WWN.Craft.noBonus"), 1: "+1", 2: "+2", 3: "+3" },
      targets: Object.fromEntries(this.#targets.map(t => [t.id, t.name])),
      mods: named(this.#mods), hasMods: this.#mods.length > 0, ownMod: !f.modUuid,
      craftLevels: { 1: "Craft-1", 2: "Craft-2", 3: "Craft-3" },
      salvages: { 0: loc("WWN.Craft.noSalvage"), 1: "1", 2: "2", 3: "3" },
      modCosts: choices([1000, 2500, 4000, 5000, 10000, 20000], v => sp(Number(v))),
      maintenance: this.#maintenance(), artisan: artisanLevel(actor) > 0, canSaveSalvage: this.#salvageSaverReady(),
      learnable: Object.fromEntries(this.#learnable.map(s => [s.uuid, `${s.name} (${loc("WWN.Spell.levelN", { level: s.system.level })})`])),
      spellLevels: choices([1, 2, 3, 4, 5], v => loc("WWN.Spell.levelN", { level: v })),
      arts: named(c.arts), customIsArt: !!f.customUuid,
      customTimes: choices([1, 3, 7, 14, 30, 60, 90, 180, 360], v => timeText(Number(v))),
      skills: { "": loc("WWN.Craft.noCheck"), ...Object.fromEntries(CONFIG.WWN.skills.map(s => [s, s])) },
      difficulties: { 6: "6", 8: "8", 10: "10", 12: "12", 14: "14" }, customCheck: !!f.customSkill,
      name: draft.name, error: draft.error, warnings: p ? this.#warnings(draft) : [],
      summary: p && {
        time: timeText(p.days), materials: p.materials ? sp(p.materials) : "", lab: p.lab ? sp(p.lab) : "", total: p.lab ? sp(total) : "",
        check: p.difficulty ? loc("WWN.Craft.checkLine", { skill: p.skill, difficulty: p.difficulty }) : loc("WWN.Craft.noCheck"),
        bonus: p.bonus, rush: p.rushDifficulty, components: p.components, salvage: p.salvage
      },
      free: total === 0, canPay: !!payFromPurse(actor.system.currency, total), purse: sp(actor.system.currency.gp * 10 + actor.system.currency.sp + actor.system.currency.cp / 10)
    });
    context.blocked = !!draft.error || !p || (f.pay && !context.canPay);
    return context;
  }

  static #onChange(event, form, formData) {
    const data = { ...formData.object };
    for (const key of NUMBERS) if (key in data) data[key] = Number(data[key]) || 0;
    const { choices: f } = this;
    Object.assign(f, data);
    if (f.customSkill && !f.customDifficulty) f.customDifficulty = "8";
    if (!f.customSkill) f.customDifficulty = "";
    this.render();
  }

  static #onPickKind(event, target) {
    this.choices.kind = target.dataset.kind;
    this.render();
  }

  static async #onStart() {
    const draft = this.#draft();
    if (draft.error || !draft.plan || this._starting) return;
    this._starting = true;
    try {
      const started = await startProject(this.actor, {
        name: draft.name, kind: this.choices.kind, plan: draft.plan, data: draft.data, pay: this.choices.pay
      });
      if (!started) return;
      if (draft.saveSalvage) await this.actor.setFlag(SYSTEM, "salvageSaved", game.time.worldTime);
      this.close();
    } finally {
      this._starting = false;
    }
  }
}
