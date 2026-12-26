/**
 * Guided character builder. Walks a player through creation step by step and
 * reads backgrounds, classes, foci and spells from the world and from every
 * installed Item compendium, so content modules plug straight in.
 */
import {
  ATTRIBUTE_ORDER, COMBAT_SKILLS, STANDARD_ARRAY, STARTING_SILVER_FORMULA,
  classSummary, focusLevelsAvailable, hitPointFormula, parseTableEntry, poolAttributes, allocationPoints, allocationFromPicks,
  artFitsPick, artKeyList, artList, artOpen, artPicksByList, baseArtName, classInfo, startingGrantedArts, startingFocusPicks, startingHp,
  silverAfterShopping, traditionName, trainingChoices
} from "../rules/builder.mjs";
import { attributeModifier, modifierOptions } from "../rules/attributes.mjs";
import { spellLists } from "../rules/spellcasting.mjs";
import { isUntrained } from "../character/untrained.mjs";
import {
  activeSteps, applyHeroicSkill, artClasses, baseAttributes, finalAttributes, finalModifiers, focusModifierPending, heroicFrayChoice,
  heroicSwapOptions, initialState, pickedEffortSkill, pruneArts, removeFocus, resolveSkills, startingArtNames, statResults, stepErrors,
  takenAttributes
} from "./state.mjs";
import { canTakeFocus, dieHardHp, focusLevels, singleLevel } from "../rules/foci.mjs";
import { activeRules, hpPerLevel } from "../rules/effects.mjs";
import { classFitsMagic, focusFitsMagic } from "../rules/gritty.mjs";
import { allowedOptions } from "../rules/origins.mjs";
import { magicLevel } from "../character/gritty.mjs";
import { HEROIC_HP_BONUS, HEROIC_KINDS, frayKinds, heroicClassLimit } from "../rules/heroic.mjs";
import { itemInfo } from "./info.mjs";
import { gatherNameTables, rollName } from "./names.mjs";
import { allowedFoci, enabledOptions, enabledOrigins } from "./origins.mjs";

const { ApplicationV2, HandlebarsApplicationMixin, DialogV2 } = foundry.applications.api;

const INDEX_FIELDS = [
  "system.partial", "system.archetype", "system.spellcaster", "system.tradition",
  "system.combat", "system.bonusSkill", "system.level", "system.artTradition", "system.grantedArts", "system.artPicks",
  "system.contents", "system.silver", "system.cost", "system.origin", "system.category", "system.kind", "system.modifiers",
  "system.option", "system.requires", "system.exclusive", "system.group", "system.repeatable",
  "system.excludes", "system.requiresClass", "system.maxMod", "system.grantsTradition", "system.minLevel", "system.requiresArt", "system.casting"
];

/**
 * Every Item of a type in the world and in Item compendiums the user can see,
 * without optional rules that are off or classes and foci the world's magic
 * rules out. `all` leaves nothing out.
 */
export async function gatherItems(type, { all = false } = {}) {
  const found = game.items.filter(i => i.type === type).map(i => ({
    uuid: i.uuid, name: i.name, img: i.img, type: i.type, system: i.system, source: game.i18n.localize("WWN.Builder.world")
  }));
  for (const pack of game.packs) {
    if (pack.documentName !== "Item" || !pack.visible) continue;
    const index = await pack.getIndex({ fields: ["type", ...INDEX_FIELDS] });
    for (const entry of index) {
      if (entry.type !== type) continue;
      found.push({ uuid: entry.uuid, name: entry.name, img: entry.img, type: entry.type, system: entry.system ?? {}, source: pack.title });
    }
  }
  found.sort((a, b) => a.name.localeCompare(b.name));
  if (all) return found;
  const level = magicLevel();
  const fits = { class: i => classFitsMagic(i, level), focus: i => focusFitsMagic(i, level) }[type] ?? (() => true);
  return allowedOptions(found, enabledOptions()).filter(fits);
}

export class WwnCharacterBuilder extends HandlebarsApplicationMixin(ApplicationV2) {
  constructor(actor, options = {}) {
    super(options);
    this.actor = actor;
    this.build = initialState();
    this.build.name = actor.name;
    this.content = null;
  }

  static DEFAULT_OPTIONS = {
    id: "wwn-builder-{id}",
    tag: "form",
    classes: ["wwn-auto", "wwn-builder"],
    position: { width: 720, height: 720 },
    window: { title: "WWN.Builder.title", icon: "fa-solid fa-hat-wizard", resizable: true },
    form: { handler: WwnCharacterBuilder.#onChange, submitOnChange: true, closeOnSubmit: false },
    actions: {
      next: WwnCharacterBuilder.#onNext,
      back: WwnCharacterBuilder.#onBack,
      goto: WwnCharacterBuilder.#onGoto,
      rollAttributes: WwnCharacterBuilder.#onRollAttributes,
      rollTable: WwnCharacterBuilder.#onRollTable,
      undoTableRoll: WwnCharacterBuilder.#onUndoTableRoll,
      toggleClass: WwnCharacterBuilder.#onToggleClass,
      addFocus: WwnCharacterBuilder.#onAddFocus,
      removeFocus: WwnCharacterBuilder.#onRemoveFocus,
      toggleSpell: WwnCharacterBuilder.#onToggleSpell,
      toggleArt: WwnCharacterBuilder.#onToggleArt,
      rollHp: WwnCharacterBuilder.#onRollHp,
      maxHp: WwnCharacterBuilder.#onMaxHp,
      showInfo: WwnCharacterBuilder.#onShowInfo,
      rollSilver: WwnCharacterBuilder.#onRollSilver,
      rollName: WwnCharacterBuilder.#onRollName,
      addToCart: WwnCharacterBuilder.#onAddToCart,
      removeFromCart: WwnCharacterBuilder.#onRemoveFromCart,
      finish: WwnCharacterBuilder.#onFinish
    }
  };

  static PARTS = {
    body: { template: "systems/wwn-auto/templates/builder/builder.hbs", scrollable: [".builder-step"] }
  };

  get title() {
    return `${game.i18n.localize("WWN.Builder.title")}: ${this.actor.name}`;
  }

  async #loadContent() {
    if (this.content) return this.content;
    const [backgrounds, classes, foci, spells, arts, skills, heroics] = await Promise.all(
      ["background", "class", "focus", "spell", "art", "skill", "heroic"].map(t => gatherItems(t))
    );
    const nameTables = await gatherNameTables();
    const [packages, weapons, armor, gear] = await Promise.all(["package", "weapon", "armor", "gear"].map(t => gatherItems(t)));
    const shop = [...weapons, ...armor, ...gear].filter(i => Number(i.system?.cost) > 0);
    this.content = { backgrounds, classes, foci, spells, arts, skills, heroics, nameTables, packages, shop };
    return this.content;
  }

  get #allSkills() {
    return CONFIG.WWN.skills;
  }

  #spellChoices() {
    // A class's tradition may list several spell lists, e.g. "High Magic, Elementalist".
    const traditions = spellLists(this.build.classes, this.build.foci);
    return (this.content?.spells ?? []).filter(s => {
      if (Number(s.system.level ?? 1) !== 1) return false;
      const t = String(s.system.tradition ?? "").toLowerCase();
      return !traditions.size || !t || traditions.has(t);
    });
  }

  /** Arts a pick can be spent on, leaving out the ones the classes gain anyway and those another pick took. */
  #artChoices(key) {
    const granted = new Set(classSummary(artClasses(this.build)).grantedArts.map(n => n.toLowerCase()));
    const known = startingArtNames(this.build);
    const taken = new Set((this.build.arts ?? []).filter(a => a.list !== key).map(a => a.uuid));
    return (this.content?.arts ?? []).filter(a => artFitsPick(a, key) && artOpen(a, { level: 1, known })
      && (a.system.repeatable || (!granted.has(baseArtName(a.name)) && !taken.has(a.uuid))));
  }

  /** How many arts each pick can choose from. */
  #artsAvailable() {
    return Object.fromEntries(Object.keys(artPicksByList(artClasses(this.build))).map(key => [key, this.#artChoices(key).length]));
  }

  get #errorContext() {
    return {
      allSkills: this.#allSkills, spellsAvailable: this.#spellChoices().length, artsAvailable: this.#artsAvailable(),
      magicLevel: magicLevel(),
      packagesAvailable: (this.content?.packages.length ?? 0) > 0
    };
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const content = await this.#loadContent();
    const s = this.build;
    const steps = activeSteps(s);
    if (!steps.includes(s.step)) s.step = steps.at(-1);
    this.#dropStaleHp();
    const spellChoices = this.#spellChoices();
    const errorCtx = this.#errorContext;
    const currentScores = finalAttributes(s);
    const skillUuid = name => content.skills.find(k => k.name.toLowerCase() === String(name ?? "").toLowerCase())?.uuid ?? null;
    const errors = stepErrors(s.step, s, errorCtx).map(e => game.i18n.localize(e));
    const final = finalAttributes(s);
    const summary = classSummary(s.classes);
    const mods = finalModifiers(s);
    const skillsNow = () => applyHeroicSkill(resolved.skills, s.heroic === "expert" ? s : {}, this.#allSkills);
    const focusAvail = startingFocusPicks(s.classes, { heroic: s.heroic });
    const heroicOn = game.settings.get("wwn-auto", "heroicClasses");
    const resolved = resolveSkills(s, this.#allSkills, COMBAT_SKILLS);
    const stepIndex = steps.indexOf(s.step);

    this.nameCulture ??= content.nameTables[0]?.culture ?? "";
    this.nameKind ??= "any";
    Object.assign(context, {
      ...this.#gearContext(content),
      nameCultures: content.nameTables.map(c => ({ value: c.culture, label: c.culture, selected: c.culture === this.nameCulture })),
      nameKinds: ["any", "male", "female"].map(k => ({ value: k, label: game.i18n.localize(`WWN.Builder.nameKind.${k}`), selected: k === this.nameKind })),
      state: s,
      step: Object.fromEntries(steps.map(k => [k, k === s.step])),
      steps: steps.map((k, i) => ({
        key: k, label: `WWN.Builder.step.${k}`, active: k === s.step,
        done: i < stepIndex, reachable: i <= stepIndex || steps.slice(0, i).every(p => !stepErrors(p, s, errorCtx).length)
      })),
      errors,
      isFirst: stepIndex === 0,
      isLast: stepIndex === steps.length - 1,
      canAdvance: errors.length === 0,
      attributes: ATTRIBUTE_ORDER.map((k, i) => {
        const base = baseAttributes(s.attributes)?.[k];
        const score = final?.[k];
        return {
          key: k, label: CONFIG.WWN.attributes[k],
          rolled: s.attributes.rolled?.[i], assigned: s.attributes.assign[k] ?? "",
          base, score, mod: score === undefined ? null : attributeModifier(score),
          isFourteen: s.attributes.fourteen === k
        };
      }),
      arrayValues: STANDARD_ARRAY,
      isRoll: s.attributes.method === "roll",
      backgrounds: content.backgrounds.map(b => ({ ...b, selected: b.uuid === s.background?.uuid })),
      background: s.background && {
        ...s.background,
        learningOptions: s.background.learning.map((e, i) => ({
          index: i, entry: e, disabled: parseTableEntry(e).choose === "any" || !e
        }))
      },
      skillMethod: Object.fromEntries(["quick", "pick", "roll"].map(m => [m, s.skillMethod === m])),
      canRollTable: s.tableRolls.length < 3,
      tableRolls: s.tableRolls.map((r, i) => ({ ...r, number: i + 1 })),
      statResults: statResults(s).map(r => ({
        ...r,
        points: allocationPoints(r.parsed.amount, s.statAlloc[r.index]).map((picked, slot) => ({
          slot, number: slot + 1,
          choices: poolAttributes(r.parsed.pool).map(k => ({
            key: k, label: CONFIG.WWN.attributes[k], selected: k === picked, current: currentScores?.[k] ?? "?"
          }))
        })),
        choices: poolAttributes(r.parsed.pool).map(k => ({ key: k, label: CONFIG.WWN.attributes[k], current: currentScores?.[k] ?? "?" }))
      })),
      classes: content.classes.map(c => ({ ...c, selected: s.classes.some(x => x.uuid === c.uuid) })),
      summary,
      focusAvail,
      focusTotal: focusLevelsAvailable(focusAvail),
      focusSpent: s.foci.reduce((n, f) => n + f.levels, 0),
      foci: allowedFoci(content.foci, enabledOrigins()).filter(f => (f.system.repeatable || !s.foci.some(x => x.uuid === f.uuid))
        && canTakeFocus(f, { classes: s.classes, foci: s.foci, mods })),
      chosenFoci: s.foci.map((f, i) => ({
        ...f, index: i,
        pending: focusModifierPending(f),
        traditionChoices: f.grantsTradition ? trainingChoices(content.classes.map(classInfo), s.classes)
          .map(c => ({ key: c.uuid, label: traditionName(c), selected: c.uuid === f.training?.uuid })) : null,
        modifierPicks: (f.modifiers ?? []).map((e, j) => {
          const all = modifierOptions(e.options);
          if (all.length < 2 && !e.optional) return null;
          const taken = takenAttributes(s, i);
          const options = all.filter(k => !taken.includes(k));
          return {
            entry: j,
            label: e.raiseTo ? game.i18n.format("WWN.Focus.raiseTo", { value: e.raiseTo }) : game.i18n.format(e.value > 0 ? "WWN.Focus.modUp" : "WWN.Focus.modDown", { value: Math.abs(e.value) }),
            choices: [
              { key: "", label: game.i18n.localize(e.optional ? "WWN.Focus.modSkip" : "WWN.Focus.modUnpicked"), selected: !f.modChoices?.[j] },
              ...options.map(k => ({ key: k, label: game.i18n.localize(CONFIG.WWN.attributes[k]), selected: f.modChoices?.[j] === k }))
            ]
          };
        }).filter(Boolean)
      })),
      heroicOn,
      heroicKinds: [{ key: "", label: game.i18n.localize("WWN.Heroic.ordinary"), selected: !s.heroic },
        ...HEROIC_KINDS.map(k => ({ key: k, label: game.i18n.localize(`WWN.Heroic.name.${k}`), selected: s.heroic === k }))],
      heroicHint: s.heroic ? game.i18n.localize(`WWN.Heroic.hint.${s.heroic}`) : "",
      heroicFrays: s.heroic === "adventurer" ? frayKinds("adventurer", s.classes).map(k => ({
        key: k, label: game.i18n.localize(`WWN.Heroic.fray.${k}`), selected: s.heroicFray === k
      })) : [],
      heroicSkillChoices: s.heroic === "expert"
        ? this.#allSkills.filter(n => !["punch", "shoot", "stab", "magic"].includes(n.toLowerCase())).map(n => ({ key: n, label: n, selected: s.heroicSkill === n }))
        : [],
      heroicSwapChoices: s.heroic === "expert"
        ? heroicSwapOptions(resolved.skills, s.heroicSkill, this.#allSkills).map(n => ({ key: n, selected: s.heroicSwap === n })) : [],
      skills: skillsNow().map(k => ({ ...k, uuid: skillUuid(k.name) })),
      skillPicks: resolved.choices.map(p => ({
        ...p,
        chosenUuid: p.chosen ? skillUuid(p.chosen) : null,
        label: game.i18n.format(p.replaces ? "WWN.Builder.skillReplace" : `WWN.Builder.source.${p.source}`, { skill: p.replaces ?? "" })
      })),
      spellChoices: spellChoices.map(sp => ({ ...sp, selected: s.spells.some(x => x.uuid === sp.uuid) })),
      spellsNeeded: Math.min(summary.startingSpells, spellChoices.length),
      artGroups: Object.entries(artPicksByList(artClasses(s))).map(([list, picks]) => {
        const choices = this.#artChoices(list);
        return {
          list,
          label: artClasses(s).find(c => artList(c) === artKeyList(list))?.name ?? list,
          needed: Math.min(picks, choices.length),
          chosen: (s.arts ?? []).filter(a => a.list === list).length,
          choices: choices.map(a => ({ ...a, selected: (s.arts ?? []).some(x => x.uuid === a.uuid && x.list === list) }))
        };
      }).filter(g => g.needed > 0),
      grantedArts: classSummary(artClasses(s)).grantedArts,
      hpFormula: this.#hpFormula(),
      silverFormula: STARTING_SILVER_FORMULA,
      noContent: !content.backgrounds.length && !content.classes.length,
      allowMaxHp: game.settings.get("wwn-auto", "maxHpFirstLevel"),
      info: await itemInfo(this.infoUuid)
    });
    return context;
  }

  /** The first level's hit point roll, as it stands. Blank while attributes or classes are missing. */
  #hpFormula() {
    const final = finalAttributes(this.build);
    return final && this.build.classes.length ? hitPointFormula(1, this.build.classes, final.con, this.#hpOptions()) : "";
  }

  /** Hit points rolled before Constitution, classes or foci changed the roll have to be rolled again. */
  #dropStaleHp() {
    if (this.build.hp !== null && this.build.hpFormula !== this.#hpFormula()) this.build.hp = null;
  }

  /** Form changes update the state, then re-render. */
  static async #onChange(event, form, formData) {
    const data = foundry.utils.expandObject(formData.object);
    const s = this.build;
    if (data.method) {
      s.attributes.method = data.method;
    }
    if (data.fourteen !== undefined) s.attributes.fourteen = data.fourteen;
    if (data.assign) Object.assign(s.attributes.assign, data.assign);
    if (data.background !== undefined && data.background !== s.background?.uuid) {
      await this.#setBackground(data.background);
      this.infoUuid = data.background || null;
    }
    if (data.skillMethod && data.skillMethod !== s.skillMethod) {
      s.skillMethod = data.skillMethod;
      s.tableRolls = [];
      s.statAlloc = {};
      s.skillChoices = {};
    }
    if (data.learning) s.learningPicks = [data.learning[0] ?? "", data.learning[1] ?? ""];
    if (data.allocPick) {
      for (const [index, picks] of Object.entries(data.allocPick)) {
        s.statAlloc[index] = allocationFromPicks(Object.values(picks));
      }
    }
    if (data.focusLevel) {
      for (const [i, lvl] of Object.entries(data.focusLevel)) if (s.foci[i]) s.foci[i].levels = Number(lvl);
    }
    if (data.skill) Object.assign(s.skillChoices, data.skill);
    if (data.name !== undefined) s.name = data.name;
    if (data.nameCulture !== undefined) this.nameCulture = data.nameCulture;
    if (data.gearMethod !== undefined) s.gearMethod = data.gearMethod;
    if (data.packageUuid !== undefined) s.packageUuid = data.packageUuid;
    if (data.shopFilter !== undefined) this.shopFilter = data.shopFilter;
    if (data.nameKind !== undefined) this.nameKind = data.nameKind;
    if (data.goal !== undefined) s.goal = data.goal;
    if (data.heroic !== undefined && data.heroic !== s.heroic) {
      s.heroic = data.heroic;
      s.heroicFray = "";
      s.heroicSkill = "";
      s.heroicSwap = "";
      s.classes = [];
      s.foci = [];
      s.spells = [];
      s.arts = [];
      s.hp = null;
    }
    if (data.heroicFray !== undefined) s.heroicFray = data.heroicFray;
    if (data.heroicSkill !== undefined) s.heroicSkill = data.heroicSkill;
    if (data.heroicSwap !== undefined) s.heroicSwap = data.heroicSwap;
    if (data.focusTradition) {
      for (const [i, uuid] of Object.entries(data.focusTradition)) await this.#setTraining(s.foci[i], uuid);
    }
    if (data.focusMod) {
      for (const [i, picks] of Object.entries(data.focusMod)) {
        const focus = s.foci[i];
        if (!focus) continue;
        focus.modChoices ??= [];
        for (const [j, value] of Object.entries(picks)) focus.modChoices[Number(j)] = value;
      }
    }
    this.render();
  }

  /** Set the tradition a focus teaches. Spells and arts picked from the old one are dropped. */
  async #setTraining(focus, uuid) {
    if (!focus || (focus.training?.uuid ?? "") === uuid) return;
    const doc = uuid ? await fromUuid(uuid) : null;
    // Only the arts come with it: no skill, spells or later arts.
    focus.training = doc ? classInfo(doc) : null;
    focus.tradition = doc ? traditionName(focus.training) : "";
    this.build.spells = [];
    this.build.arts = [];
  }

  async #setBackground(uuid) {
    const s = this.build;
    s.tableRolls = [];
    s.statAlloc = {};
    s.skillChoices = {};
    s.learningPicks = ["", ""];
    if (!uuid) { s.background = null; return; }
    const doc = await fromUuid(uuid);
    if (!doc) return;
    const sys = doc.system;
    s.background = {
      uuid, name: doc.name, freeSkill: sys.freeSkill,
      quickSkills: [...sys.quickSkills], growth: [...sys.growth], learning: [...sys.learning]
    };
  }

  #move(delta) {
    const steps = activeSteps(this.build);
    const i = steps.indexOf(this.build.step) + delta;
    if (i >= 0 && i < steps.length) this.build.step = steps[i];
    this.render();
  }

  #gearContext(content) {
    const s = this.build;
    if (!content.packages.length) s.gearMethod = "silver";
    const pkg = content.packages.find(p => p.uuid === s.packageUuid);
    const filter = (this.shopFilter ?? "").toLowerCase();
    const shopping = silverAfterShopping(s.silver, s.cart);
    const typeLabel = t => game.i18n.localize(`TYPES.Item.${t}`);
    return {
      hasPackages: content.packages.length > 0,
      gearPackage: s.gearMethod === "package",
      packages: content.packages.map(p => ({ uuid: p.uuid, name: p.name, selected: p.uuid === s.packageUuid })),
      chosenPackage: pkg ? {
        uuid: pkg.uuid, silver: pkg.system?.silver ?? 0,
        contents: (pkg.system?.contents ?? []).map(c => ({ name: c.name, quantity: c.quantity }))
      } : null,
      shopFilter: this.shopFilter ?? "",
      shop: content.shop
        .filter(i => !filter || i.name.toLowerCase().includes(filter))
        .map(i => ({ uuid: i.uuid, name: i.name, cost: i.system.cost, type: typeLabel(i.type), affordable: i.system.cost <= shopping.left })),
      cart: s.cart.map((c, index) => ({ ...c, index })),
      shopping
    };
  }

  static #onAddToCart(event, target) {
    const item = this.content?.shop.find(i => i.uuid === target.dataset.uuid);
    if (!item) return;
    const line = this.build.cart.find(c => c.uuid === item.uuid);
    if (line) line.quantity += 1;
    else this.build.cart.push({ uuid: item.uuid, name: item.name, cost: Number(item.system.cost), quantity: 1 });
    this.render();
  }

  static #onRemoveFromCart(event, target) {
    const line = this.build.cart[Number(target.dataset.index)];
    if (!line) return;
    line.quantity -= 1;
    if (line.quantity <= 0) this.build.cart.splice(Number(target.dataset.index), 1);
    this.render();
  }

  static async #onRollName() {
    const culture = this.content?.nameTables.find(c => c.culture === this.nameCulture);
    if (!culture) return;
    const name = await rollName(culture, this.nameKind);
    if (name) {
      this.build.name = name;
      this.render();
    }
  }

  static #onNext() {
    const errors = stepErrors(this.build.step, this.build, this.#errorContext);
    if (errors.length) return ui.notifications.warn(game.i18n.localize(errors[0]));
    this.#move(1);
  }

  static #onBack() {
    this.#move(-1);
  }

  static #onGoto(event, target) {
    const step = target.dataset.step;
    if (target.classList.contains("unreachable")) return;
    this.build.step = step;
    this.render();
  }

  static async #onRollAttributes() {
    const roll = await new Roll("3d6").evaluate();
    const rolls = [roll];
    for (let i = 1; i < 6; i++) rolls.push(await new Roll("3d6").evaluate());
    this.build.attributes.rolled = rolls.map(r => r.total);
    this.build.attributes.fourteen = "";
    const flavor = ATTRIBUTE_ORDER.map((k, i) => `${game.i18n.localize(CONFIG.WWN.attributes[k])} ${rolls[i].total}`).join(", ");
    await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor: this.actor }),
      flavor: `${game.i18n.localize("WWN.Builder.rolledAttributes")}: ${flavor}`,
      rolls
    });
    this.render();
  }

  static async #onRollTable(event, target) {
    const table = target.dataset.table;
    const s = this.build;
    if (!s.background || s.tableRolls.length >= 3) return;
    const entries = s.background[table];
    const roll = await new Roll(`1d${entries.length}`).evaluate();
    const entry = entries[roll.total - 1] ?? "";
    s.tableRolls.push({ table, roll: roll.total, entry });
    await roll.toMessage({
      speaker: ChatMessage.getSpeaker({ actor: this.actor }),
      flavor: `${s.background.name}: ${game.i18n.localize(`WWN.Background.${table}`)} → ${entry}`
    });
    this.render();
  }

  static #onUndoTableRoll() {
    const s = this.build;
    s.tableRolls.pop();
    delete s.statAlloc[s.tableRolls.length];
    this.render();
  }

  static async #onToggleClass(event, target) {
    const uuid = target.closest("[data-uuid]").dataset.uuid;
    const s = this.build;
    const existing = s.classes.findIndex(c => c.uuid === uuid);
    if (existing >= 0) s.classes.splice(existing, 1);
    else {
      const doc = await fromUuid(uuid);
      if (!doc) return;
      const entry = { ...classInfo(doc), uuid };
      if (s.heroic) s.classes = heroicClassPick(s.classes, entry, s.heroic);
      // Picking a full class replaces everything; partials stack up to two.
      else if (!entry.partial) s.classes = [entry];
      else s.classes = [...s.classes.filter(c => c.partial), entry].slice(-2);
    }
    s.foci = [];
    s.spells = [];
    s.arts = [];
    s.hp = null;
    // Skills picked for the old classes and foci would land on the new ones.
    s.skillChoices = Object.fromEntries(Object.entries(s.skillChoices).filter(([id]) => !/^(class|focus)\d/.test(id)));
    this.render();
  }

  static async #onAddFocus(event, target) {
    const uuid = target.closest("[data-uuid]").dataset.uuid;
    const doc = await fromUuid(uuid);
    if (!doc) return;
    this.build.foci.push({
      uuid, name: doc.name, combat: doc.system.combat, bonusSkill: doc.system.bonusSkill, levels: 1,
      modifiers: doc.system.toObject?.().modifiers ?? doc.system.modifiers ?? [], modChoices: [],
      rules: doc.system.rules ?? [], requires: doc.system.requires, exclusive: doc.system.exclusive, option: doc.system.option,
      excludes: doc.system.excludes, requiresClass: doc.system.requiresClass, maxMod: doc.system.maxMod, repeatable: doc.system.repeatable,
      grantsTradition: doc.system.grantsTradition, tradition: "", training: null,
      single: singleLevel(doc.system)
    });
    this.render();
  }

  static #onRemoveFocus(event, target) {
    const index = Number(target.dataset.index);
    if (this.build.foci[index]?.training) Object.assign(this.build, { spells: [], arts: [] });
    removeFocus(this.build, index);
    this.render();
  }

  static #onToggleSpell(event, target) {
    const uuid = target.closest("[data-uuid]").dataset.uuid;
    const s = this.build;
    const i = s.spells.findIndex(x => x.uuid === uuid);
    if (i >= 0) s.spells.splice(i, 1);
    else if (s.spells.length < classSummary(s.classes).startingSpells) {
      const name = this.#spellChoices().find(sp => sp.uuid === uuid)?.name ?? "";
      s.spells.push({ uuid, name });
    }
    this.render();
  }

  static #onToggleArt(event, target) {
    const { uuid, list } = target.closest("[data-uuid]").dataset;
    const s = this.build;
    s.arts ??= [];
    const i = s.arts.findIndex(x => x.uuid === uuid && x.list === list);
    if (i >= 0) {
      s.arts.splice(i, 1);
      pruneArts(s);
    } else {
      const art = this.#artChoices(list).find(a => a.uuid === uuid);
      const picks = artPicksByList(artClasses(s))[list] ?? 0;
      if (art && s.arts.filter(a => a.list === list).length < picks) s.arts.push({ uuid, name: art.name, list, requiresArt: art.system.requiresArt ?? "" });
    }
    this.render();
  }

  static async #onRollHp() {
    const formula = this.#hpFormula();
    if (!formula) return;
    const roll = await new Roll(formula).evaluate();
    Object.assign(this.build, { hp: startingHp(roll.total), hpFormula: formula });
    await roll.toMessage({
      speaker: ChatMessage.getSpeaker({ actor: this.actor }),
      flavor: game.i18n.format("WWN.Builder.rolledHp", { hp: this.build.hp })
    });
    this.render();
  }

  /** Take the most the starting hit point roll could give, when the world allows it. */
  static async #onMaxHp() {
    const formula = this.#hpFormula();
    if (!formula || !game.settings.get("wwn-auto", "maxHpFirstLevel")) return;
    const roll = await new Roll(formula).evaluate({ maximize: true });
    Object.assign(this.build, { hp: startingHp(roll.total), hpFormula: formula });
    this.render();
  }

  /** Hit point options: origin foci's Constitution changes and Heroic Resilience. */
  #hpOptions() {
    const { foci, heroic } = this.build;
    const rules = activeRules(foci.map(f => ({ name: f.name, type: "focus", system: { level: f.levels, rules: f.rules } })));
    const perLevel = dieHardHp(focusLevels(foci), 1) + hpPerLevel(rules);
    return { conMod: finalModifiers(this.build)?.con ?? null, bonus: (heroic ? HEROIC_HP_BONUS : 0) + perLevel };
  }

  static #onShowInfo(event, target) {
    this.infoUuid = target.dataset.uuid || null;
    this.render();
  }

  static async #onRollSilver() {
    const roll = await new Roll(STARTING_SILVER_FORMULA).evaluate();
    this.build.silver = roll.total;
    await roll.toMessage({
      speaker: ChatMessage.getSpeaker({ actor: this.actor }),
      flavor: game.i18n.localize("WWN.Builder.rolledSilver")
    });
    this.render();
  }

  static async #onFinish() {
    // A second click while the first is still writing would make everything twice.
    if (this._finishing) return;
    this._finishing = true;
    try {
      await this.#finish();
    } finally {
      this._finishing = false;
    }
  }

  async #finish() {
    const s = this.build;
    this.#dropStaleHp();
    for (const step of activeSteps(s)) {
      const errors = stepErrors(step, s, this.#errorContext);
      if (errors.length) {
        s.step = step;
        this.render();
        return ui.notifications.warn(game.i18n.localize(errors[0]));
      }
    }
    if (this.actor.items.some(i => !isUntrained(i))) {
      const ok = await DialogV2.confirm({
        window: { title: game.i18n.localize("WWN.Builder.title") },
        content: `<div class="wwn-auto wwn-dialog"><p>${game.i18n.localize("WWN.Builder.replaceWarning")}</p></div>`
      });
      if (!ok) return;
    }
    await applyBuild(this.actor, s, this.#allSkills);
    ui.notifications.info(game.i18n.format("WWN.Builder.done", { name: s.name }));
    this.close();
    this.actor.sheet.render(true);
  }
}

/** Copy a compendium or world item into plain creation data. */
async function itemData(uuid, overrides = {}) {
  const doc = await fromUuid(uuid);
  if (!doc) return null;
  const data = doc.toObject();
  delete data._id;
  data._stats = { compendiumSource: uuid };
  return foundry.utils.mergeObject(data, overrides);
}

/**
 * Starting gear: a package's contents and cash, or what was bought with rolled
 * silver. Package lines without a compendium match become plain gear.
 */
async function startingGear(state) {
  const gearItems = [];
  if (state.gearMethod === "package" && state.packageUuid) {
    const pkg = await fromUuid(state.packageUuid);
    if (!pkg) return { gearItems, silver: state.silver };
    for (const line of pkg.system.contents ?? []) {
      const data = line.uuid ? await itemData(line.uuid, { system: { location: line.location } }) : null;
      // "Arrows, 20" holds 20 arrows, so a package's one bundle gives 20.
      if (data) data.system.quantity = (data.system.quantity ?? 1) * line.quantity;
      gearItems.push(data ?? { name: line.name, type: "gear", system: { quantity: line.quantity, location: line.location } });
    }
    return { gearItems, silver: pkg.system.silver ?? 0 };
  }
  for (const line of state.cart ?? []) {
    const data = await itemData(line.uuid);
    if (!data) continue;
    // Bundles such as "Arrows, 20" stay one item; buying two doubles the quantity.
    data.system.quantity = (data.system.quantity ?? 1) * line.quantity;
    gearItems.push(data);
  }
  const silver = state.silver === null ? null : silverAfterShopping(state.silver, state.cart).left;
  return { gearItems, silver };
}

/** Write the finished build onto the actor. */
export async function applyBuild(actor, state, allSkills) {
  const scores = finalAttributes(state);
  let { skills } = resolveSkills(state, allSkills, COMBAT_SKILLS);
  const skillDocs = await gatherItems("skill");

  const items = [];
  if (state.background) items.push(await itemData(state.background.uuid));
  for (const [i, c] of state.classes.entries()) {
    const effortSkill = pickedEffortSkill(state, i);
    items.push(await itemData(c.uuid, effortSkill ? { system: { effortSkill } } : {}));
  }
  state.foci.forEach((f, i) => { f.skill = state.skillChoices[`focus${i}`] ?? (/\bor\b|any/i.test(f.bonusSkill ?? "") ? "" : f.bonusSkill ?? ""); });
  for (const f of state.foci) items.push(await itemData(f.uuid, { system: { level: f.levels, modChoices: f.modChoices ?? [], skill: f.skill, tradition: f.tradition ?? "" } }));
  if (state.heroic) {
    const heroics = await gatherItems("heroic");
    const match = heroics.find(h => h.system?.kind === state.heroic);
    const overrides = { system: { kind: state.heroic, fray: heroicFrayChoice(state) ?? "", heroicSkill: state.heroicSkill } };
    items.push(match ? await itemData(match.uuid, overrides)
      : { name: game.i18n.localize(`WWN.Heroic.name.${state.heroic}`), type: "heroic", ...overrides });
  }
  for (const sp of state.spells) items.push(await itemData(sp.uuid));
  // Arts every class gains, found by name in its art list, then the picked ones.
  const artDocs = await gatherItems("art");
  for (const c of artClasses(state)) {
    for (const name of startingGrantedArts(c)) {
      const candidates = artDocs.filter(a => baseArtName(a.name) === name.toLowerCase());
      const match = candidates.find(a => String(a.system.tradition ?? "").toLowerCase() === artList(c)) ?? candidates[0];
      if (match) items.push(await itemData(match.uuid));
    }
  }
  for (const art of state.arts ?? []) items.push(await itemData(art.uuid));
  // Heroic Skill: the Heroic Expert's pick is set to level-4.
  if (state.heroic === "expert") skills = applyHeroicSkill(skills, state, allSkills);
  for (const skill of skills) {
    const match = skillDocs.find(d => d.name.toLowerCase() === skill.name.toLowerCase());
    if (match) items.push(await itemData(match.uuid, { system: { level: skill.level } }));
    else {
      items.push({
        name: skill.name, type: "skill",
        system: { level: skill.level, combat: COMBAT_SKILLS.includes(skill.name) }
      });
    }
  }

  const { gearItems, silver } = await startingGear(state);
  items.push(...gearItems);

  // Replace earlier class/background/focus/skill/spell/art items; keep gear.
  const replaced = ["background", "class", "focus", "skill", "spell", "art", "heroic"];
  const old = actor.items.filter(i => replaced.includes(i.type) && !isUntrained(i)).map(i => i.id);
  if (old.length) await actor.deleteEmbeddedDocuments("Item", old);

  await actor.update({
    name: state.name.trim(),
    "system.level": 1,
    "system.xp": 0,
    ...freshStart(actor),
    "system.attributes": Object.fromEntries(Object.entries(scores).map(([k, v]) => [k, { value: v }])),
    "system.hp": { value: state.hp, max: state.hp },
    "system.currency.sp": silver ?? actor.system.currency.sp,
    "system.details.background": state.background?.name ?? "",
    "system.details.goal": state.goal
  });
  await actor.createEmbeddedDocuments("Item", items.filter(Boolean));
  Hooks.callAll("wwn.characterBuilt", actor, state);
}

/** Spent and unspent advancement, casts and Committed Effort from an earlier build, all back to nothing. */
export function freshStart(actor) {
  const { advancement = {}, effort = {} } = actor.system;
  const none = { scene: 0, day: 0, indefinite: 0 };
  // Updates merge into the stored lists, so each entry is emptied by name.
  const zero = list => Object.fromEntries(Object.keys(list ?? {}).map(k => [k, 0]));
  return {
    "system.advancement": {
      skillPoints: 0, expertPoints: 0, attributeBoosts: 0, focusPicks: 0, spellPicks: 0,
      artPicks: zero(advancement.artPicks), spellClasses: zero(advancement.spellClasses)
    },
    "system.spellsCast": 0,
    "system.effort": { ...none, pools: Object.fromEntries(Object.keys(effort.pools ?? {}).map(k => [k, { ...none }])) }
  };
}

/**
 * Add a class to a heroic build: Warriors and Experts take one full class;
 * Mages and Adventurers take one full and one partial, or three partials.
 */
function heroicClassPick(current, entry, kind) {
  const limit = heroicClassLimit(kind);
  if (limit.total === 1) return [entry];
  const full = current.filter(c => !c.partial);
  const partial = current.filter(c => c.partial);
  if (!entry.partial) return [entry, ...partial.slice(-1)];
  if (full.length) return [...full, entry];
  return [...partial, entry].slice(-limit.partial);
}
