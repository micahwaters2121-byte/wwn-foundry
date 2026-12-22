import { WwnActorSheet, effectContext } from "./base-actor-sheet.mjs";
import { WwnCharacterBuilder } from "../builder/builder-app.mjs";
import { WwnAdvancement, xpTrack } from "../builder/advancement-app.mjs";
import { canLevelUp } from "../rules/advancement.mjs";
import { ACTION_TYPES, COMBAT_ACTIONS, runCombatAction } from "../combat/actions.mjs";
import { modifierOptions } from "../rules/attributes.mjs";
import { determinationFormula, frayFormula, legateCost } from "../rules/heroic.mjs";
import { archetypesOf, becomeLegate, heroicDetermination, heroicFray, legatePurchase, legatesEnabled } from "../heroic.mjs";

/** Core icons for the Combat tab's actions. */
const COMBAT_ICONS = {
  melee: "icons/svg/sword.svg", ranged: "icons/svg/target.svg", snap: "icons/svg/lightning.svg",
  swarm: "icons/svg/combat.svg", charge: "icons/svg/wingfoot.svg", execution: "icons/svg/skull.svg",
  shatter: "icons/svg/hazard.svg", castSpell: "icons/svg/book.svg", totalDefense: "icons/svg/shield.svg",
  screen: "icons/svg/shield.svg", withdraw: "icons/svg/door-exit.svg", run: "icons/svg/wingfoot.svg",
  useSkill: "icons/svg/dice-target.svg", readyStow: "icons/svg/item-bag.svg", reload: "icons/svg/upgrade.svg",
  drop: "icons/svg/falling.svg", pickUp: "icons/svg/item-bag.svg", prone: "icons/svg/falling.svg",
  standUp: "icons/svg/up.svg", hold: "icons/svg/clockwork.svg", delay: "icons/svg/clockwork.svg"
};

const T = "systems/wwn-auto/templates/actor";

/** Character sheet laid out like the Tidy 5e sheet: header band, tabs, item rows. */
export class WwnCharacterSheet extends WwnActorSheet {
  static DEFAULT_OPTIONS = {
    classes: ["character"],
    position: { width: 760, height: 860 },
    actions: {
      rollSkill: WwnCharacterSheet.#onRollSkill,
      rollAttack: WwnCharacterSheet.#onRollAttack,
      setLocation: WwnCharacterSheet.#onSetLocation,
      useArt: WwnCharacterSheet.#onUseArt,
      castSpell: WwnCharacterSheet.#onCastSpell,
      combatAction: WwnCharacterSheet.#onCombatAction,
      toggleFrail: WwnCharacterSheet.#onToggleFrail,
      togglePrepared: WwnCharacterSheet.#onTogglePrepared,
      reclaimEffort: WwnCharacterSheet.#onReclaimEffort,
      endScene: WwnCharacterSheet.#onEndScene,
      rest: WwnCharacterSheet.#onRest,
      openBuilder: WwnCharacterSheet.#onOpenBuilder,
      openAdvancement: WwnCharacterSheet.#onOpenAdvancement,
      heroicAction: WwnCharacterSheet.#onHeroicAction,
      becomeLegate: WwnCharacterSheet.#onBecomeLegate,
      legateBuy: WwnCharacterSheet.#onLegateBuy
    }
  };

  static PARTS = {
    header: { template: `${T}/character-header.hbs` },
    tabs: { template: "templates/generic/tab-navigation.hbs" },
    main: { template: `${T}/character-main.hbs`, scrollable: [""] },
    inventory: { template: `${T}/character-inventory.hbs`, scrollable: [""] },
    magic: { template: `${T}/character-magic.hbs`, scrollable: [""] },
    combat: { template: `${T}/character-combat.hbs`, scrollable: [""] },
    effects: { template: `${T}/character-effects.hbs`, scrollable: [""] },
    biography: { template: `${T}/character-biography.hbs`, scrollable: [""] }
  };

  static TABS = {
    primary: {
      tabs: [
        { id: "main", icon: "fa-solid fa-dice-d20" },
        { id: "combat", icon: "fa-solid fa-swords" },
        { id: "inventory", icon: "fa-solid fa-sack" },
        { id: "magic", icon: "fa-solid fa-wand-sparkles" },
        { id: "effects", icon: "fa-solid fa-bolt" },
        { id: "biography", icon: "fa-solid fa-feather" }
      ],
      initial: "main",
      labelPrefix: "WWN.Tab"
    }
  };

  /** Characters with no spellcasting or Effort class, spells or arts don't need the Magic tab. */
  get hasMagic() {
    const items = this.document.items;
    return !!this.document.system.casting || this.document.system.legate?.active
      || (legatesEnabled() && game.user.isGM && items.some(i => i.type === "class"))
      || items.some(i => i.type === "spell" || i.type === "art" || (i.type === "class" && (i.system.spellcaster || i.system.effortSkill)));
  }

  _configureRenderParts(options) {
    const parts = super._configureRenderParts(options);
    if (!this.hasMagic) delete parts.magic;
    return parts;
  }

  _prepareTabs(group) {
    if (group === "primary" && !this.hasMagic && this.tabGroups.primary === "magic") this.tabGroups.primary = "main";
    const tabs = super._prepareTabs(group);
    if (group === "primary" && !this.hasMagic) delete tabs.magic;
    return tabs;
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const items = [...this.document.items].sort((a, b) => (a.sort || 0) - (b.sort || 0));
    const ofType = (...types) => items.filter(i => types.includes(i.type));

    context.attributes = Object.entries(CONFIG.WWN.attributes).map(([key, label]) => ({
      key, label, abbr: `WWN.AttributeAbbr.${key}`, value: context.system.attributes[key].value, mod: context.system.attributes[key].mod,
      modChange: context.system.attributes[key].modChange
    }));
    context.saves = Object.entries(CONFIG.WWN.saves).map(([key, label]) => ({
      key, label, value: context.system.saves[key]
    }));
    context.skills = ofType("skill");
    context.foci = ofType("focus");
    context.classes = ofType("class");
    context.features = ofType("feature");
    context.heroics = ofType("heroic");
    // Origin foci with an attribute modifier still to pick.
    context.focusNeedsPick = Object.fromEntries(context.foci.map(f => [f.id, focusNeedsPick(f.system)]));
    // Effort pools, each with the form path its Committed Effort is stored at.
    context.effortPools = (context.system.effortPools ?? []).map(p => ({
      ...p, path: p.key === "general" ? "system.effort" : `system.effort.pools.${p.key}`
    }));
    if (!context.effortPools.length && !context.system.effort.auto) {
      context.effortPools = [{ key: "general", label: "", max: 0, scene: 0, day: 0, indefinite: 0, available: 0, path: "system.effort" }];
    }
    context.isGM = game.user.isGM;
    context.showLegate = legatesEnabled() && (context.system.legate.active || game.user.isGM);
    if (context.system.legate.active) {
      const legate = context.system.legate;
      const archetypes = archetypesOf(this.document);
      context.legateBuys = ["writ", "effort", "skills", "focus"].map(id => {
        const cost = id === "writ"
          ? (legate.writPicks ? 0 : legateCost("writ", { inClass: archetypes.length > 0 }))
          : legateCost(id, { pool: legate.effort });
        return { id, label: `WWN.Legate.buy.${id}`, cost: id === "writ" && !legate.writPicks ? `${cost}+` : cost, affordable: legate.xp >= cost };
      });
    }
    context.heroicActions = heroicActions(context.system, this._expanded);
    context.weapons = ofType("weapon").map(w => ({ item: w, ...this.document.attackParts(w) }));
    const physical = ofType("weapon", "armor", "gear");
    context.readied = physical.filter(i => i.system.location === "readied");
    context.stowed = physical.filter(i => i.system.location === "stowed");
    context.elsewhere = physical.filter(i => i.system.location === "other");
    context.spells = ofType("spell");
    context.arts = ofType("art");
    const enc = context.system.encumbrance;
    context.encPct = {
      readied: Math.min(100, Math.round((enc.readied.value / Math.max(1, enc.readied.max)) * 100)),
      stowed: Math.min(100, Math.round((enc.stowed.value / Math.max(1, enc.stowed.max)) * 100))
    };
    const pct = (v, m) => Math.max(0, Math.min(100, Math.round((Number(v) || 0) / Math.max(1, Number(m) || 0) * 100)));
    context.hpPct = pct(context.system.hp.value, context.system.hp.max);
    context.strainPct = pct(context.system.strain.value, context.system.strain.max);
    const adv = context.system.advancement;
    context.canLevelUp = canLevelUp(context.system.level, context.system.xp, xpTrack());
    context.hasPoints = adv.skillPoints + adv.expertPoints + adv.focusPicks > 0;
    context.enrichedBiography = await this._enrich(context.system.details.biography);
    Object.assign(context, effectContext(this.document));
    // Combat tab: Readied weapons to act with, and the actions grouped by type.
    const readiedWeapons = context.weapons.map(w => w.item).filter(w => w.system.location === "readied");
    const chosen = readiedWeapons.find(w => w.id === this._combatWeaponId) ?? readiedWeapons[0];
    context.combatWeapons = readiedWeapons.map(w => ({ id: w.id, name: w.name, damage: w.system.damage, selected: w === chosen }));
    context.combatInMelee = !!this._combatInMelee;
    context.combatGroups = ACTION_TYPES.map(type => ({
      label: `WWN.Combat.type.${type}`,
      actions: COMBAT_ACTIONS.filter(a => a.type === type).map(a => ({
        id: a.id, name: `WWN.Combat.${a.id}.name`, desc: `WWN.Combat.${a.id}.desc`,
        img: COMBAT_ICONS[a.id] ?? "icons/svg/combat.svg", open: this._expanded?.has(`combat-${a.id}`)
      }))
    }));
    // Descriptions shown when a spell, art, focus or feature name is clicked.
    context.summaries = {};
    for (const item of [...context.spells, ...context.arts, ...context.foci, ...context.features]) {
      let html = item.system.description ?? "";
      if (item.type === "focus") html += [item.system.levels?.one, item.system.levels?.two].filter(Boolean).join("");
      context.summaries[item.id] = await this._enrich(html || `<p>${game.i18n.localize("WWN.NoDescription")}</p>`);
    }
    context.expanded = Object.fromEntries([...(this._expanded ?? [])].map(id => [id, true]));
    return context;
  }

  static #onRollSkill(event, target) {
    return this.document.rollSkill(this._itemFromEvent(target)?.id);
  }

  static #onRollAttack(event, target) {
    return this.document.rollAttack(this._itemFromEvent(target)?.id);
  }

  static #onUseArt(event, target) {
    return this.document.useArt(this._itemFromEvent(target)?.id);
  }

  static #onCastSpell(event, target) {
    return this.document.castSpell(this._itemFromEvent(target)?.id);
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    const select = this.element.querySelector(".combat-weapon-select");
    select?.addEventListener("change", event => {
      event.stopPropagation();
      this._combatWeaponId = select.value;
    });
    const melee = this.element.querySelector(".combat-in-melee");
    melee?.addEventListener("change", event => {
      event.stopPropagation();
      this._combatInMelee = melee.checked;
    });
  }

  static #onCombatAction(event, target) {
    const weapons = this.document.items.filter(i => i.type === "weapon" && i.system.location === "readied");
    const weapon = weapons.find(w => w.id === this._combatWeaponId) ?? weapons[0] ?? null;
    return runCombatAction(this.document, target.dataset.combat, {
      weapon, inMelee: !!this._combatInMelee,
      showMagic: () => this.hasMagic && this.changeTab("magic", "primary")
    });
  }

  static #onToggleFrail() {
    return this.document.update({ "system.frail": !this.document.system.frail });
  }

  static #onTogglePrepared(event, target) {
    const spell = this._itemFromEvent(target);
    return spell?.update({ "system.prepared": !spell.system.prepared });
  }

  static #onReclaimEffort(event, target) {
    return this.document.reclaimEffort(target.dataset.pool);
  }

  static #onHeroicAction(event, target) {
    const id = target.dataset.heroic;
    if (id === "fray") return heroicFray(this.document);
    if (id === "determination") return heroicDetermination(this.document);
    return null;
  }

  static #onBecomeLegate() {
    return becomeLegate(this.document);
  }

  static #onLegateBuy(event, target) {
    return legatePurchase(this.document, target.dataset.purchase);
  }

  static #onEndScene() {
    return this.document.endScene();
  }

  static async #onRest() {
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: game.i18n.localize("WWN.Rest.night") },
      content: `<p>${game.i18n.localize("WWN.Rest.confirm")}</p>`
    });
    if (ok) return this.document.rest();
  }

  static #onOpenAdvancement() {
    return new WwnAdvancement(this.document).render(true);
  }

  static #onOpenBuilder() {
    return new WwnCharacterBuilder(this.document).render(true);
  }

  static #onSetLocation(event, target) {
    const item = this._itemFromEvent(target);
    const location = target.dataset.location;
    if (!item || !location || item.system.location === location) return;
    return item.update({ "system.location": location });
  }

}

/** Whether a focus has a modifier entry still waiting for its owner's pick. */
function focusNeedsPick(system) {
  return (system.modifiers ?? []).some((e, i) => {
    if (e.optional) return false;
    const options = modifierOptions(e.options);
    return options.length > 1 && !options.includes(system.modChoices?.[i]);
  });
}

/** Heroic Fray and Heroic Determination rows for the Combat tab. */
function heroicActions(system, expanded) {
  if (!system.heroic) return [];
  const level = system.level;
  const rows = [];
  const fray = system.heroic.fray;
  rows.push({
    id: "fray", img: "icons/svg/sword.svg", type: "WWN.Combat.type.onTurn",
    name: fray ? `${game.i18n.localize(`WWN.Heroic.fray.${fray}`)} (${frayFormula(fray, level)})` : game.i18n.localize("WWN.Heroic.frayName"),
    desc: game.i18n.localize(fray ? `WWN.Heroic.frayText.${fray}` : "WWN.Heroic.pickFray")
  });
  rows.push({
    id: "determination", img: "icons/svg/heal.svg", type: "WWN.Combat.type.onTurn",
    name: `${game.i18n.localize("WWN.Heroic.determination")} (${determinationFormula(level)})`,
    desc: game.i18n.localize("WWN.Heroic.determinationText")
  });
  return rows.map(r => ({ ...r, open: expanded?.has(`heroic-${r.id}`) }));
}
