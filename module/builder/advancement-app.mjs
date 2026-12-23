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
import { artFitsPick, artKeyList, artList, bonusSkillOptions, classSummary, hitPointFormula, levelUpHp, levelUpMagic, skillKey } from "../rules/builder.mjs";
import { castingLimits, castingTable } from "../rules/spellcasting.mjs";
import { gatherItems } from "./builder-app.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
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
  return actor.items.filter(i => i.type === "class").map(c => ({
    uuid: c.uuid, name: c.name, archetype: c.system.archetype, partial: c.system.partial, spellcaster: c.system.spellcaster,
    tradition: c.system.tradition, artTradition: c.system.artTradition,
    spellsPerLevel: c.system.spellsPerLevel, artLevels: c.system.artLevels, artSchedule: c.system.artSchedule,
    perks: c.system.perks, combatSkill: c.system.combatSkill
  }));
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
      fociToRaise: ownedFoci.filter(f => f.system.level < 2 && !singleLevel(f.system)).map(f => ({ uuid: f.uuid, id: f.id, name: f.name, owned: true })),
      fociNew: allowedFoci(this.foci, enabledOrigins()).filter(f => !ownedFoci.some(o => o.name === f.name)
        && canTakeFocus(f, { classes: actorClasses(actor), foci: ownedFoci.map(o => o.system) })),
      ...magic,
      // Nothing left to spend: no focus, spell or art picks, and no skill or attribute purchase is affordable.
      allDone: !canLevelUp(sys.level, sys.xp, track) && adv.focusPicks === 0
        && !magic.spellPicks && !magic.artGroups.length
        && !skills.some(k => k.can) && !payFor(skillRaiseCost(-1), pools).ok
        && !(boostPay?.ok)
    });
    return context;
  }

  static async #onLevelUp() {
    const actor = this.actor;
    const sys = actor.system;
    if (!canLevelUp(sys.level, sys.xp, xpTrack())) return;
    const level = sys.level + 1;
    const classes = actorClasses(actor);
    // Origin foci can change the Constitution modifier; Heroic Resilience adds 12 to every roll (p.357).
    const roll = await new Roll(hitPointFormula(level, classes, sys.attributes.con.value, {
      conMod: sys.attributes.con.mod, bonus: (sys.heroic ? HEROIC_HP_BONUS : 0) + dieHardHp(sys.foci, level) + hpPerLevel(sys.rules) * level
    })).evaluate();
    const hp = levelUpHp(sys.hp.max, roll.total);
    const points = skillPointsGained(classSummary(classes).expertPerks);
    const focus = gainsFocus(level) ? 1 : 0;
    const magic = levelUpMagic(classes, level);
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
    this.render();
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

  static async #onRaiseSkill(event, target) {
    const skill = this.actor.items.get(target.closest("[data-item-id]").dataset.itemId);
    const step = skill && skillRaiseCost(skill.system.level);
    if (!step) return;
    if (await this.#spend(step, COMBAT.includes(skillKey(skill.name)))) {
      await skill.update({ "system.level": skill.system.level + 1 });
    }
    this.render();
  }

  static async #onNewSkill(event, target) {
    const name = target.closest(".new-skill").querySelector("select").value;
    if (!name) return;
    if (await this.#spend(skillRaiseCost(-1), COMBAT.includes(skillKey(name)))) {
      await this.#createSkill(name, 0);
    }
    this.render();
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

  static async #onBoostAttribute(event, target) {
    const key = target.dataset.attribute;
    const step = attributeBoostCost(this.actor.system.advancement.attributeBoosts);
    if (!step || this.actor.system.attributes[key].value >= 18) return;
    if (await this.#spend(step, false)) {
      await this.actor.update({
        [`system.attributes.${key}.value`]: this.actor.system.attributes[key].value + 1,
        "system.advancement.attributeBoosts": this.actor.system.advancement.attributeBoosts + 1
      });
    }
    this.render();
  }

  /** Spend a Focus pick: raise an owned Focus to level 2, or add a new one. */
  static #onFinish() {
    return this.close();
  }

  /** Spells and arts owed from levelling, with what can be picked for each. */
  #magicChoices() {
    const actor = this.actor;
    const adv = actor.system.advancement;
    const classes = actorClasses(actor);
    const ownedNames = new Set(actor.items.filter(i => ["spell", "art"].includes(i.type)).map(i => i.name.toLowerCase()));
    const limits = castingLimits(castingTable(classes), actor.system.level);
    const traditions = new Set(classes.filter(c => c.spellcaster)
      .flatMap(c => String(c.tradition ?? "").split(",")).map(t => t.trim().toLowerCase()).filter(Boolean));
    const spellPicks = adv.spellPicks ?? 0;
    const spellChoices = spellPicks && limits ? (this.spells ?? []).filter(s => {
      const t = String(s.system.tradition ?? "").toLowerCase();
      return Number(s.system.level ?? 1) <= limits.maxLevel && (!traditions.size || !t || traditions.has(t))
        && !ownedNames.has(s.name.toLowerCase());
    }).sort((a, b) => (a.system.level - b.system.level) || a.name.localeCompare(b.name))
      .map(s => ({ uuid: s.uuid, name: s.name, img: s.img, level: s.system.level, source: s.source })) : [];
    const artGroups = Object.entries(adv.artPicks ?? {}).filter(([, n]) => n > 0).map(([list, count]) => ({
      list, count,
      label: classes.find(c => artList(c) === artKeyList(list))?.name ?? list,
      arts: (this.arts ?? []).filter(a => artFitsPick(a, list)
        && (a.system.repeatable || !ownedNames.has(a.name.toLowerCase()))).map(a => ({ uuid: a.uuid, name: a.name, img: a.img }))
    })).filter(g => g.arts.length);
    return { spellPicks: spellChoices.length ? spellPicks : 0, spellChoices, artGroups };
  }

  static async #onTakeSpell(event, target) {
    const adv = this.actor.system.advancement;
    if (!adv.spellPicks) return;
    const data = (await fromUuid(target.closest("[data-uuid]").dataset.uuid))?.toObject();
    if (!data) return;
    delete data._id;
    await this.actor.createEmbeddedDocuments("Item", [data]);
    await this.actor.update({ "system.advancement.spellPicks": adv.spellPicks - 1 });
    this.render();
  }

  static async #onTakeArt(event, target) {
    const { uuid, list } = target.closest("[data-uuid]").dataset;
    const picks = { ...(this.actor.system.advancement.artPicks ?? {}) };
    if (!picks[list]) return;
    const data = (await fromUuid(uuid))?.toObject();
    if (!data) return;
    delete data._id;
    await this.actor.createEmbeddedDocuments("Item", [data]);
    picks[list] -= 1;
    await this.actor.update({ "system.advancement.artPicks": picks });
    this.render();
  }

  static async #onTakeFocus(event, target) {
    const actor = this.actor;
    if (actor.system.advancement.focusPicks < 1) return ui.notifications.warn(game.i18n.localize("WWN.Advance.noFocus"));
    const { itemId, uuid } = target.closest("[data-uuid]").dataset;
    if (itemId) {
      await actor.items.get(itemId)?.update({ "system.level": 2 });
    } else {
      const data = (await fromUuid(uuid))?.toObject();
      if (!data) return;
      delete data._id;
      data.system.level = 1;
      const raised = await this.#raiseByFocus(data);
      if (!raised) return;
      if (Object.keys(raised).length) await actor.update(raised);
      const [created] = await actor.createEmbeddedDocuments("Item", [data]);
      // A bonus skill from a Focus taken after creation counts as 3 skill points on it.
      if (data.system.bonusSkill) {
        let skill = null;
        const entries = focusBonusSkill({ name: data.name, bonusSkill: data.system.bonusSkill }, actorClasses(actor)).split(";");
        for (const entry of entries.map(e => e.trim()).filter(Boolean)) {
          const granted = await this.#grantFocusSkill(entry);
          skill ??= granted;
        }
        if (skill) await created?.update({ "system.skill": skill });
      }
      // Die Hard is retroactive: two maximum hit points per level already gained.
      const hp = (dieHardHp(focusLevels([data]), 1) + hpPerLevel(activeRules([data]))) * actor.system.level;
      if (hp) {
        await actor.update({
          "system.hp.max": Math.max(1, actor.system.hp.max + hp), "system.hp.value": Math.max(1, actor.system.hp.value + hp)
        });
      }
    }
    await actor.update({ "system.advancement.focusPicks": actor.system.advancement.focusPicks - 1 });
    this.render();
  }

  /** Attribute scores a new focus raises, asking which when there is a choice. Null if the player backs out. */
  async #raiseByFocus(data) {
    const { attributes } = this.actor.system;
    const entries = data.system.modifiers ?? [];
    const picks = [...(data.system.modChoices ?? [])];
    for (const [i, e] of entries.entries()) {
      const options = modifierOptions(e.options);
      if (!e.raiseTo || (options.length === 1 && !e.optional)) continue;
      const skip = e.optional ? `<option value="">${game.i18n.localize("WWN.Focus.modSkip")}</option>` : "";
      const pick = await foundry.applications.api.DialogV2.prompt({
        window: { title: data.name },
        content: `<div class="wwn-auto wwn-dialog"><label>${game.i18n.format("WWN.Focus.raiseTo", { value: e.raiseTo })}
          <select name="attribute">${skip}${options.map(k => `<option value="${k}">${game.i18n.localize(CONFIG.WWN.attributes[k])} ${attributes[k].value}</option>`).join("")}</select></label></div>`,
        rejectClose: false,
        ok: { callback: (event, button) => ({ key: button.form.elements.attribute.value }) }
      });
      if (!pick) return null;
      picks[i] = pick.key;
    }
    data.system.modChoices = Array.from(picks, p => p ?? "");
    const scores = Object.fromEntries(Object.entries(attributes).map(([k, a]) => [k, a.value]));
    return Object.fromEntries(Object.entries(raiseScores(scores, entries, picks))
      .filter(([k, v]) => v !== scores[k]).map(([k, v]) => [`system.attributes.${k}.value`, v]));
  }

  async #grantFocusSkill(entry) {
    // A choice ("Punch or Stab", "Any Non-combat") asks which skill to take.
    let name = entry;
    const options = bonusSkillOptions(entry, CONFIG.WWN.skills);
    if (options) {
      name = await foundry.applications.api.DialogV2.prompt({
        window: { title: game.i18n.localize("WWN.Focus.bonusSkill") },
        content: `<div class="wwn-auto wwn-dialog"><label>${game.i18n.localize("WWN.Focus.chooseSkill")}
          <select name="skill">${options.map(o => `<option value="${o}">${o}</option>`).join("")}</select></label></div>`,
        rejectClose: false,
        ok: { callback: (event, button) => button.form.elements.skill.value }
      });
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
