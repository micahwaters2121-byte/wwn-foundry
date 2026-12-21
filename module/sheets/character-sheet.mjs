import { WwnActorSheet } from "./base-actor-sheet.mjs";
import { WwnCharacterBuilder } from "../builder/builder-app.mjs";
import { WwnAdvancement, xpTrack } from "../builder/advancement-app.mjs";
import { canLevelUp } from "../rules/advancement.mjs";

const T = "systems/wwn-auto/templates/actor";

/** Character sheet laid out like the Tidy 5e sheet: header band, tabs, item rows. */
export class WwnCharacterSheet extends WwnActorSheet {
  static DEFAULT_OPTIONS = {
    classes: ["character"],
    position: { width: 760, height: 860 },
    actions: {
      rollSkill: WwnCharacterSheet.#onRollSkill,
      rollAttack: WwnCharacterSheet.#onRollAttack,
      toggleLocation: WwnCharacterSheet.#onToggleLocation,
      useArt: WwnCharacterSheet.#onUseArt,
      castSpell: WwnCharacterSheet.#onCastSpell,
      togglePrepared: WwnCharacterSheet.#onTogglePrepared,
      reclaimEffort: WwnCharacterSheet.#onReclaimEffort,
      endScene: WwnCharacterSheet.#onEndScene,
      rest: WwnCharacterSheet.#onRest,
      openBuilder: WwnCharacterSheet.#onOpenBuilder,
      openAdvancement: WwnCharacterSheet.#onOpenAdvancement
    }
  };

  static PARTS = {
    header: { template: `${T}/character-header.hbs` },
    tabs: { template: "templates/generic/tab-navigation.hbs" },
    main: { template: `${T}/character-main.hbs`, scrollable: [""] },
    inventory: { template: `${T}/character-inventory.hbs`, scrollable: [""] },
    magic: { template: `${T}/character-magic.hbs`, scrollable: [""] },
    biography: { template: `${T}/character-biography.hbs`, scrollable: [""] }
  };

  static TABS = {
    primary: {
      tabs: [
        { id: "main", icon: "fa-solid fa-dice-d20" },
        { id: "inventory", icon: "fa-solid fa-sack" },
        { id: "magic", icon: "fa-solid fa-wand-sparkles" },
        { id: "biography", icon: "fa-solid fa-feather" }
      ],
      initial: "main",
      labelPrefix: "WWN.Tab"
    }
  };

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const items = [...this.document.items].sort((a, b) => (a.sort || 0) - (b.sort || 0));
    const ofType = (...types) => items.filter(i => types.includes(i.type));

    context.attributes = Object.entries(CONFIG.WWN.attributes).map(([key, label]) => ({
      key, label, abbr: `WWN.AttributeAbbr.${key}`, value: context.system.attributes[key].value, mod: context.system.attributes[key].mod
    }));
    context.saves = Object.entries(CONFIG.WWN.saves).map(([key, label]) => ({
      key, label, value: context.system.saves[key]
    }));
    context.skills = ofType("skill");
    context.foci = ofType("focus");
    context.classes = ofType("class");
    context.features = ofType("feature");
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

  static #onTogglePrepared(event, target) {
    const spell = this._itemFromEvent(target);
    return spell?.update({ "system.prepared": !spell.system.prepared });
  }

  static #onReclaimEffort() {
    return this.document.reclaimEffort();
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

  static #onToggleLocation(event, target) {
    const item = this._itemFromEvent(target);
    if (!item) return;
    const next = { readied: "stowed", stowed: "other", other: "readied" }[item.system.location] ?? "stowed";
    return item.update({ "system.location": next });
  }
}
