/**
 * Level-up guide and skill point spending. Opened from the character sheet.
 */
import { allowedFoci, enabledOrigins } from "./origins.mjs";
import { isUntrained } from "../character/untrained.mjs";
import {
  attributeBoostCost, canLevelUp, focusSkillGrant, gainsFocus, payFor, skillPointsGained,
  skillRaiseCost, xpForLevel
} from "../rules/advancement.mjs";
import { HEROIC_HP_BONUS } from "../rules/heroic.mjs";
import { canTakeFocus, dieHardHp, focusBonusSkill, focusLevels, singleLevel } from "../rules/foci.mjs";
import { modifierOptions, raiseScores } from "../rules/attributes.mjs";
import { activeRules, hpPerLevel } from "../rules/effects.mjs";
import {
  artFitsPick, artKeyList, artList, artOpen, artPicksByList, bonusSkillOptions, classInfo, classSummary, hitPointFormula, levelUpHp, levelUpMagic,
  skillKey, spellClassChoices, startingGrantedArts, traditionName, trainingChoices
} from "../rules/builder.mjs";
import { spellPickFor } from "../rules/spellcasting.mjs";
import { gatherItems } from "./builder-app.mjs";

const { ApplicationV2, HandlebarsApplicationMixin, DialogV2 } = foundry.applications.api;
const SYSTEM = "wwn-auto";
const COMBAT = ["punch", "shoot", "stab"];

export function registerAdvancementSettings() {
  game.settings.register(SYSTEM, "maxHpFirstLevel", {
    name: "WWN.Settings.maxHp.name",
    hint: "WWN.Settings.maxHp.hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: true
  });
  game.settings.register(SYSTEM, "xpTrack", {
    name: "WWN.Settings.xpTrack.name",
    hint: "WWN.Settings.xpTrack.hint",
    scope: "world",
    config: true,
    type: String,
    choices: { fast: "WWN.Settings.xpTrack.fast", slow: "WWN.Settings.xpTrack.slow" },
    default: "fast"
  });
}

export function xpTrack() {
  return game.settings.get(SYSTEM, "xpTrack");
}

/** Class info used by the rules helpers, read from the actor's class items. */
function actorClasses(actor) {
  return actor.items.filter(i => i.type === "class").map(classInfo);
}

/** Ask the player to pick one of [{value, label}]. Null if they back out. */
async function choose(title, label, options) {
  const pick = await DialogV2.prompt({
    window: { title },
    content: `<div class="wwn-auto wwn-dialog"><label>${label}
      <select name="pick">${options.map(o => `<option value="${foundry.utils.escapeHTML(o.value)}">${foundry.utils.escapeHTML(o.label)}</option>`).join("")}</select></label></div>`,
    rejectClose: false,
    ok: { callback: (event, button) => ({ value: button.form.elements.pick.value }) }
  });
  return pick?.value ?? null;
}

export class WwnAdvancement extends HandlebarsApplicationMixin(ApplicationV2) {
  constructor(actor, options = {}) {
    super(options);
    this.actor = actor;
    this.foci = null;
  }

  static DEFAULT_OPTIONS = {
    id: "wwn-advancement-{id}",
    classes: ["wwn-auto", "wwn-builder", "wwn-advancement"],
    position: { width: 560, height: 680 },
    window: { title: "WWN.Advance.title", icon: "fa-solid fa-arrow-up-right-dots", resizable: true },
    actions: {
      levelUp: WwnAdvancement.#onLevelUp,
      raiseSkill: WwnAdvancement.#onRaiseSkill,
      newSkill: WwnAdvancement.#onNewSkill,
      boostAttribute: WwnAdvancement.#onBoostAttribute,
      takeFocus: WwnAdvancement.#onTakeFocus,
      takeSpell: WwnAdvancement.#onTakeSpell,
      takeArt: WwnAdvancement.#onTakeArt,
      finish: WwnAdvancement.#onFinish
    }
  };

  static PARTS = {
    body: { template: "systems/wwn-auto/templates/builder/advancement.hbs", scrollable: [".builder-step"] }
  };

  get title() {
    return `${game.i18n.localize("WWN.Advance.title")}: ${this.actor.name}`;
  }

  /** Redraw with the actor, so XP awarded while this is open counts at once. */
  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    this.actor.apps[this.id] = this;
  }

  _onClose(options) {
    super._onClose(options);
    delete this.actor.apps[this.id];
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const actor = this.actor;
    const sys = actor.system;
    const adv = sys.advancement;
    const track = xpTrack();
    const pools = { level: sys.level, general: adv.skillPoints, expert: adv.expertPoints };
    this.foci ??= await gatherItems("focus");
    this.spells ??= await gatherItems("spell");
    this.arts ??= await gatherItems("art");
    const magic = this.#magicChoices();

    const skills = actor.items.filter(i => i.type === "skill" && !isUntrained(i)).sort((a, b) => a.name.localeCompare(b.name)).map(s => {
      const step = skillRaiseCost(s.system.level);
      const pay = step && payFor(step, { ...pools, combat: COMBAT.includes(skillKey(s.name)) });
      return { id: s.id, name: s.name, level: s.system.level, cost: step?.cost, minLevel: step?.minLevel, can: !!pay?.ok, max: !step };
    });
    const owned = new Set(skills.map(s => skillKey(s.name)));
    const boost = attributeBoostCost(adv.attributeBoosts);
    const boostPay = boost && payFor(boost, pools);
    const ownedFoci = actor.items.filter(i => i.type === "focus");

    Object.assign(context, {
      actor, sys, adv,
      nextXp: xpForLevel(sys.level + 1, track),
      canLevel: canLevelUp(sys.level, sys.xp, track),
      nextLevel: sys.level + 1,
      skills,
      newSkills: CONFIG.WWN.skills.filter(n => !owned.has(skillKey(n))),
      newSkillPay: payFor(skillRaiseCost(-1), pools).ok,
      attributes: Object.entries(CONFIG.WWN.attributes).map(([key, label]) => ({
        key, label, value: sys.attributes[key].value, can: !!boostPay?.ok && sys.attributes[key].value < 18
      })),
      boost,
      focusPicks: adv.focusPicks,
      fociToRaise: ownedFoci.filter(f => f.system.level < 2 && !singleLevel(f.system)).map(f => ({
        uuid: f.uuid, id: f.id, owned: true,
        // Two copies of a repeatable focus are told apart by their skill.
        name: f.system.repeatable && f.system.skill ? `${f.name} (${f.system.skill})` : f.name
      })),
      fociNew: allowedFoci(this.foci, enabledOrigins()).filter(f => (f.system.repeatable || !ownedFoci.some(o => o.name === f.name))
        && canTakeFocus(f, {
          classes: actorClasses(actor), foci: ownedFoci.map(o => o.system),
          mods: Object.fromEntries(Object.entries(sys.attributes).map(([k, a]) => [k, a.mod]))
        })),
      ...magic,
      // Nothing left to spend: no focus, spell or art picks, and no skill or attribute purchase is affordable.
      allDone: !canLevelUp(sys.level, sys.xp, track) && adv.focusPicks === 0
        && !magic.spellPicks && !magic.artGroups.length
        && !skills.some(k => k.can) && !payFor(skillRaiseCost(-1), pools).ok
        && !(boostPay?.ok)
    });
    return context;
  }

  /** Run a change once at a time: a double click would spend the same pick twice. */
  async #once(work) {
    if (this._busy) return;
    this._busy = true;
    try {
      await work();
    } finally {
      this._busy = false;
    }
    this.render();
  }

  static #onLevelUp() {
    return this.#once(() => this.#levelUp());
  }

  async #levelUp() {
    const actor = this.actor;
    const sys = actor.system;
    if (!canLevelUp(sys.level, sys.xp, xpTrack())) return;
    const level = sys.level + 1;
    const classes = actorClasses(actor);
    const magic = levelUpMagic(classes, level);
    // Two partial Mages learn from one class's lists, chosen anew each level.
    const spellClasses = { ...(sys.advancement.spellClasses ?? {}) };
    const learners = spellClassChoices(classes);
    if (learners.length) {
      const list = await choose(game.i18n.format("WWN.Advance.levelUpTo", { level }), game.i18n.localize("WWN.Advance.learnFrom"),
        learners.map(c => ({ value: artList(c), label: traditionName(c) })));
      if (list === null) return;
      magic.spells = Number(learners.find(c => artList(c) === list).spellsPerLevel);
      spellClasses[list] = (spellClasses[list] ?? 0) + magic.spells;
    }
    // Origin foci can change the Constitution modifier; Heroic Resilience adds 12 to every roll (p.357).
    const roll = await new Roll(hitPointFormula(level, classes, sys.attributes.con.value, {
      conMod: sys.attributes.con.mod, bonus: (sys.heroic ? HEROIC_HP_BONUS : 0) + dieHardHp(sys.foci, level) + hpPerLevel(sys.rules) * level
    })).evaluate();
    const hp = levelUpHp(sys.hp.max, roll.total);
    const points = skillPointsGained(classSummary(classes).expertPerks);
    const focus = gainsFocus(level) ? 1 : 0;
    const artPicks = { ...(sys.advancement.artPicks ?? {}) };
    for (const [list, n] of Object.entries(magic.arts)) artPicks[list] = (artPicks[list] ?? 0) + n;
    await actor.update({
      "system.level": level,
      "system.hp.max": hp,
      "system.hp.value": sys.hp.value + (hp - sys.hp.max),
      "system.advancement.skillPoints": sys.advancement.skillPoints + points.general,
      "system.advancement.expertPoints": sys.advancement.expertPoints + points.expert,
      "system.advancement.focusPicks": sys.advancement.focusPicks + focus,
      "system.advancement.spellPicks": (sys.advancement.spellPicks ?? 0) + magic.spells,
      "system.advancement.spellClasses": spellClasses,
      "system.advancement.artPicks": artPicks
    });
    const gained = await this.#gainArts(magic.gained);
    const lines = [
      game.i18n.format("WWN.Advance.hpLine", { roll: roll.total, hp }),
      game.i18n.format("WWN.Advance.pointsLine", { points: points.general + points.expert }),
      game.i18n.localize("WWN.Advance.savesLine")
    ];
    if (focus) lines.push(game.i18n.localize("WWN.Advance.focusLine"));
    if (magic.spells) lines.push(game.i18n.format("WWN.Advance.newSpellsLine", { n: magic.spells }));
    const artCount = Object.values(magic.arts).reduce((a, b) => a + b, 0);
    if (artCount) lines.push(game.i18n.format("WWN.Advance.newArtsLine", { n: artCount }));
    if (gained.length) lines.push(game.i18n.format("WWN.Advance.gainedArtsLine", { names: gained.join(", ") }));
    await roll.toMessage({
      speaker: ChatMessage.getSpeaker({ actor }),
      flavor: `${game.i18n.format("WWN.Advance.reached", { name: actor.name, level })}<div class="flavor-lines">${lines.join("<br>")}</div>`
    });
    Hooks.callAll("wwn.levelUp", actor, level);
  }

  /** Add the arts a class simply gains at a level. Returns their names. */
  async #gainArts(gained) {
    const names = [];
    this.arts ??= await gatherItems("art");
    for (const { name, list } of gained) {
      const art = this.arts.find(a => artFitsPick(a, `${list}|${name.toLowerCase()}`));
      if (!art || (!art.system.repeatable && this.actor.items.some(i => i.type === "art" && i.name === art.name))) continue;
      const data = (await fromUuid(art.uuid)).toObject();
      delete data._id;
      await this.actor.createEmbeddedDocuments("Item", [data]);
      names.push(art.name);
    }
    return names;
  }

  /** Spend points, Expert points first where allowed. */
  async #spend(step, combat) {
    const adv = this.actor.system.advancement;
    const pay = payFor(step, { level: this.actor.system.level, general: adv.skillPoints, expert: adv.expertPoints, combat });
    if (!pay.ok) {
      ui.notifications.warn(game.i18n.localize(pay.reason === "level" ? "WWN.Advance.tooLow" : "WWN.Advance.noPoints"));
      return false;
    }
    await this.actor.update({
      "system.advancement.skillPoints": adv.skillPoints - pay.general,
      "system.advancement.expertPoints": adv.expertPoints - pay.expert
    });
    return true;
  }

  static #onRaiseSkill(event, target) {
    return this.#once(() => this.#raiseSkill(target.closest("[data-item-id]").dataset.itemId));
  }

  async #raiseSkill(id) {
    const skill = this.actor.items.get(id);
    const step = skill && skillRaiseCost(skill.system.level);
    if (!step) return;
    if (await this.#spend(step, COMBAT.includes(skillKey(skill.name)))) {
      await skill.update({ "system.level": skill.system.level + 1 });
    }
  }

  static #onNewSkill(event, target) {
    const name = target.closest(".new-skill").querySelector("select").value;
    if (name) return this.#once(() => this.#newSkill(name));
  }

  async #newSkill(name) {
    if (await this.#spend(skillRaiseCost(-1), COMBAT.includes(skillKey(name)))) {
      await this.#createSkill(name, 0);
    }
  }

  async #createSkill(name, level) {
    const docs = await gatherItems("skill");
    const match = docs.find(d => skillKey(d.name) === skillKey(name));
    if (match) {
      const data = (await fromUuid(match.uuid)).toObject();
      delete data._id;
      data.system.level = level;
      return this.actor.createEmbeddedDocuments("Item", [data]);
    }
    return this.actor.createEmbeddedDocuments("Item", [{
      name, type: "skill", system: { level, combat: COMBAT.includes(skillKey(name)) }
    }]);
  }

  static #onBoostAttribute(event, target) {
    return this.#once(() => this.#boostAttribute(target.dataset.attribute));
  }

  async #boostAttribute(key) {
    const step = attributeBoostCost(this.actor.system.advancement.attributeBoosts);
    if (!step || this.actor.system.attributes[key].value >= 18) return;
    if (await this.#spend(step, false)) {
      await this.actor.update({
        [`system.attributes.${key}.value`]: this.actor.system.attributes[key].value + 1,
        "system.advancement.attributeBoosts": this.actor.system.advancement.attributeBoosts + 1
      });
    }
  }

  static #onFinish() {
    return this.close();
  }

  /** Spells and arts owed from levelling, with what can be picked for each. */
  #magicChoices() {
    const actor = this.actor;
    const adv = actor.system.advancement;
    const classes = actorClasses(actor);
    const ownedNames = new Set(actor.items.filter(i => ["spell", "art"].includes(i.type)).map(i => i.name.toLowerCase()));
    const known = actor.items.filter(i => i.type === "art").map(i => i.name);
    // The highest spell level comes from the sheet, which knows about heroic classes.
    const maxLevel = actor.system.casting?.maxLevel ?? 0;
    const spellPicks = adv.spellPicks ?? 0;
    const spellChoices = spellPicks ? (this.spells ?? []).filter(s => Number(s.system.level ?? 1) <= maxLevel
      && this.#pickFor(s) !== null && !ownedNames.has(s.name.toLowerCase())).sort((a, b) => (a.system.level - b.system.level) || a.name.localeCompare(b.name))
      .map(s => ({ uuid: s.uuid, name: s.name, img: s.img, level: s.system.level, source: s.source })) : [];
    const artGroups = Object.entries(adv.artPicks ?? {}).filter(([, n]) => n > 0).map(([list, count]) => ({
      list, count,
      label: classes.find(c => artList(c) === artKeyList(list))?.name ?? list,
      arts: (this.arts ?? []).filter(a => artFitsPick(a, list) && artOpen(a, { level: actor.system.level, known })
        && (a.system.repeatable || !ownedNames.has(a.name.toLowerCase()))).map(a => ({ uuid: a.uuid, name: a.name, img: a.img }))
    })).filter(g => g.arts.length);
    return { spellPicks: spellChoices.length ? spellPicks : 0, spellChoices, artGroups };
  }

  /** The owed pick a spell would use up: a class's list, "" for any, or null if it can't be learned. */
  #pickFor(spell) {
    const { spellPicks = 0, spellClasses } = this.actor.system.advancement;
    return spellPickFor(spell.system.tradition, {
      spellPicks, spellClasses, classes: actorClasses(this.actor), foci: this.actor.items.filter(i => i.type === "focus").map(i => i.system)
    });
  }

  static #onTakeSpell(event, target) {
    return this.#once(() => this.#takeSpell(target.closest("[data-uuid]").dataset.uuid));
  }

  async #takeSpell(uuid) {
    const adv = this.actor.system.advancement;
    if (!adv.spellPicks) return;
    const data = (await fromUuid(uuid))?.toObject();
    const from = data && this.#pickFor(data);
    if (!data || from === null) return;
    delete data._id;
    await this.actor.createEmbeddedDocuments("Item", [data]);
    const update = { "system.advancement.spellPicks": adv.spellPicks - 1 };
    if (from) update["system.advancement.spellClasses"] = { ...adv.spellClasses, [from]: adv.spellClasses[from] - 1 };
    await this.actor.update(update);
  }

  static #onTakeArt(event, target) {
    const { uuid, list } = target.closest("[data-uuid]").dataset;
    return this.#once(() => this.#takeArt(uuid, list));
  }

  async #takeArt(uuid, list) {
    const picks = { ...(this.actor.system.advancement.artPicks ?? {}) };
    if (!picks[list]) return;
    const data = (await fromUuid(uuid))?.toObject();
    if (!data) return;
    delete data._id;
    await this.actor.createEmbeddedDocuments("Item", [data]);
    picks[list] -= 1;
    await this.actor.update({ "system.advancement.artPicks": picks });
  }

  static #onTakeFocus(event, target) {
    return this.#once(() => this.#takeFocus(target.closest("[data-uuid]").dataset));
  }

  /** Spend a Focus pick: raise an owned Focus to level 2, or add a new one. */
  async #takeFocus({ itemId, uuid }) {
    const actor = this.actor;
    if (actor.system.advancement.focusPicks < 1) return ui.notifications.warn(game.i18n.localize("WWN.Advance.noFocus"));
    if (itemId) {
      const focus = actor.items.get(itemId);
      if (!focus || focus.system.level >= 2) return;
      const data = focus.toObject();
      const raised = await this.#raiseByFocus(data, 2);
      if (!raised) return;
      if (Object.keys(raised).length) await actor.update(raised);
      await focus.update({ "system.level": 2, "system.modChoices": data.system.modChoices });
    } else {
      const data = (await fromUuid(uuid))?.toObject();
      if (!data) return;
      delete data._id;
      data.system.level = 1;
      const training = data.system.grantsTradition ? await this.#pickTradition(data.name) : null;
      if (data.system.grantsTradition && !training) return;
      if (training) data.system.tradition = traditionName(training);
      const raised = await this.#raiseByFocus(data, 1);
      if (!raised) return;
      if (Object.keys(raised).length) await actor.update(raised);
      const [created] = await actor.createEmbeddedDocuments("Item", [data]);
      // A bonus skill from a Focus taken after creation counts as 3 skill points on it.
      if (data.system.bonusSkill) {
        let skill = null;
        const entries = focusBonusSkill({ name: data.name, bonusSkill: data.system.bonusSkill }, actorClasses(actor)).split(";");
        for (const entry of entries.map(e => e.trim()).filter(Boolean)) {
          const granted = await this.#grantFocusSkill(entry, data.system.repeatable ? this.#copies(data.name).map(f => f.system.skill) : []);
          skill ??= granted;
        }
        if (skill) await created?.update({ "system.skill": skill });
      }
      if (training) await this.#learnTradition(training);
      // Die Hard is retroactive: two maximum hit points per level already gained.
      const hp = (dieHardHp(focusLevels([data]), 1) + hpPerLevel(activeRules([data]))) * actor.system.level;
      if (hp) {
        await actor.update({
          "system.hp.max": Math.max(1, actor.system.hp.max + hp), "system.hp.value": Math.max(1, actor.system.hp.value + hp)
        });
      }
    }
    await actor.update({ "system.advancement.focusPicks": actor.system.advancement.focusPicks - 1 });
  }

  /** Every copy of a focus the character has. */
  #copies(name) {
    return this.actor.items.filter(i => i.type === "focus" && i.name === name);
  }

  /** Which tradition a focus teaches. Null if the player backs out or there is none to learn. */
  async #pickTradition(title) {
    const options = trainingChoices((await gatherItems("class")).map(classInfo), actorClasses(this.actor));
    if (!options.length) {
      ui.notifications.warn(game.i18n.localize("WWN.Advance.noTradition"));
      return null;
    }
    const uuid = await choose(title, game.i18n.localize("WWN.Tradition"), options.map(c => ({ value: c.uuid, label: traditionName(c) })));
    const doc = uuid && await fromUuid(uuid);
    return doc ? classInfo(doc) : null;
  }

  /** The arts of a first-level practitioner: some gained outright, some to pick. */
  async #learnTradition(training) {
    await this.#gainArts(startingGrantedArts(training).map(name => ({ name, list: artList(training) })));
    const artPicks = { ...(this.actor.system.advancement.artPicks ?? {}) };
    for (const [key, n] of Object.entries(artPicksByList([training]))) artPicks[key] = (artPicks[key] ?? 0) + n;
    await this.actor.update({ "system.advancement.artPicks": artPicks });
  }

  /**
   * Attribute scores a focus raises at a level, asking which attribute each change goes to
   * when there is a choice. The picks go into data. Null if the player backs out.
   */
  async #raiseByFocus(data, level) {
    const { attributes } = this.actor.system;
    const entries = data.system.modifiers ?? [];
    const picks = [...(data.system.modChoices ?? [])];
    const starts = e => (e.raiseTo ? 1 : e.minLevel ?? 1) === level;
    const taken = data.system.repeatable ? this.#copies(data.name).filter(f => f.id !== data._id).flatMap(f => f.system.modChoices) : [];
    for (const [i, e] of entries.entries()) {
      const all = modifierOptions(e.options);
      if (!starts(e) || (all.length === 1 && !e.optional)) continue;
      const label = e.raiseTo ? game.i18n.format("WWN.Focus.raiseTo", { value: e.raiseTo })
        : game.i18n.format(e.value > 0 ? "WWN.Focus.modUp" : "WWN.Focus.modDown", { value: Math.abs(e.value) });
      const pick = await choose(data.name, label, [
        ...(e.optional ? [{ value: "", label: game.i18n.localize("WWN.Focus.modSkip") }] : []),
        ...all.filter(k => !taken.includes(k)).map(k => ({ value: k, label: `${game.i18n.localize(CONFIG.WWN.attributes[k])} ${attributes[k].value}` }))
      ]);
      if (pick === null) return null;
      picks[i] = pick;
    }
    data.system.modChoices = Array.from(picks, p => p ?? "");
    const scores = Object.fromEntries(Object.entries(attributes).map(([k, a]) => [k, a.value]));
    return Object.fromEntries(Object.entries(raiseScores(scores, level === 1 ? entries : [], picks))
      .filter(([k, v]) => v !== scores[k]).map(([k, v]) => [`system.attributes.${k}.value`, v]));
  }

  /** Give a focus's bonus skill, asking which when there is a choice. taken: skills other copies of the focus have. */
  async #grantFocusSkill(entry, taken = []) {
    // A choice ("Punch or Stab", "Any Non-combat") asks which skill to take.
    let name = entry;
    const closed = new Set(taken.map(skillKey));
    const options = bonusSkillOptions(entry, CONFIG.WWN.skills)?.filter(o => !closed.has(skillKey(o)));
    if (options) {
      name = await choose(game.i18n.localize("WWN.Focus.bonusSkill"), game.i18n.localize("WWN.Focus.chooseSkill"),
        options.map(o => ({ value: o, label: o })));
      if (!name) return null;
    }
    const skill = this.actor.items.find(i => i.type === "skill" && skillKey(i.name) === skillKey(name));
    const { level, credit } = focusSkillGrant(skill?.system.level ?? -1);
    if (skill) await skill.update({ "system.level": level });
    else if (level >= 0) await this.#createSkill(name, level);
    if (credit) {
      await this.actor.update({ "system.advancement.skillPoints": this.actor.system.advancement.skillPoints + credit });
    }
    return name;
  }
}
