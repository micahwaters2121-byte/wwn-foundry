import { ACTION_TYPES, actionsFor, runCombatAction } from "../combat/actions.mjs";
import { WwnActorSheet, effectContext } from "./base-actor-sheet.mjs";

const T = "systems/wwn-auto/templates/actor";
const PHYSICAL = ["weapon", "armor", "gear"];

/** Creature sheet built around the WWN stat line, in the character sheet's frame. */
export class WwnNpcSheet extends WwnActorSheet {
  static DEFAULT_OPTIONS = {
    classes: ["npc", "wwn-framed", "wwn-rail"],
    position: { width: 864, height: 720 },
    actions: {
      rollNpcAttack: WwnNpcSheet.#onAttack,
      combatAction: WwnNpcSheet.#onCombatAction,
      rollMorale: WwnNpcSheet.#onMorale,
      rollInstinct: WwnNpcSheet.#onInstinct,
      rollNpcSkill: WwnNpcSheet.#onSkill
    }
  };

  static PARTS = {
    sidebar: { template: `${T}/npc-sidebar.hbs`, scrollable: [""] },
    header: { template: `${T}/npc-header.hbs` },
    tabs: { template: "templates/generic/tab-navigation.hbs" },
    main: { template: `${T}/npc-main.hbs`, scrollable: [""] },
    inventory: { template: `${T}/npc-inventory.hbs`, scrollable: [""] },
    biography: { template: `${T}/npc-biography.hbs`, scrollable: [""] },
    effects: { template: `${T}/npc-effects.hbs`, scrollable: [""] }
  };

  static TABS = {
    primary: {
      tabs: [
        { id: "main", icon: "fa-solid fa-dice-d20" },
        { id: "inventory", icon: "fa-solid fa-sack" },
        { id: "biography", icon: "fa-solid fa-feather" },
        { id: "effects", icon: "fa-solid fa-bolt" }
      ],
      initial: "main",
      labelPrefix: "WWN.Tab"
    }
  };

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    context.items = [...this.document.items];
    const weapons = context.items.filter(i => i.type === "weapon");
    context.weapons = weapons.map(w => {
      const s = w.system;
      const range = s.range?.normal ? `${s.range.normal}'${s.range.max && s.range.max !== s.range.normal ? `/${s.range.max}'` : ""}` : "";
      const shock = s.shock?.value > 0 ? `${s.shock.value}/${s.shock.ac > 0 ? s.shock.ac : "-"}` : "\u2014";
      return { id: w.id, name: w.name, img: w.img, damage: s.damage, shock, range };
    });
    context.abilities = context.items.filter(i => !PHYSICAL.includes(i.type));
    context.physical = context.items.filter(i => PHYSICAL.includes(i.type));
    // The stat line's own attack stays unless it only says "use the weapon" and weapons exist.
    context.showStatAttack = context.system.attacks !== 0 && !(weapons.length && /wpn/i.test(String(context.system.damage)));
    context.attackCount = weapons.length + (context.showStatAttack ? 1 : 0);
    context.grappling = ACTION_TYPES.flatMap(type => actionsFor(this.document, type)).filter(a => ["shove", "grapple", "hold"].includes(a.run))
      .map(a => ({ id: a.id, name: `WWN.Combat.${a.id}.name`, desc: `WWN.Combat.${a.id}.desc` }));
    context.summaries = {};
    for (const item of context.items) context.summaries[item.id] = await this._enrich(item.system.description || `<p>${game.i18n.localize("WWN.NoDescription")}</p>`);
    context.expanded = Object.fromEntries([...(this._expanded ?? [])].map(id => [id, true]));
    const hp = context.system.hp;
    context.hpPct = Math.max(0, Math.min(100, Math.round((Number(hp.value) || 0) / Math.max(1, Number(hp.max) || 0) * 100)));
    context.enrichedNotes = await this._enrich(context.system.notes);
    Object.assign(context, effectContext(this.document));
    const effects = context.effectGroups.flatMap(g => g.effects);
    context.effectCount = effects.length;
    context.activeEffects = effects.filter(e => !e.disabled);
    return context;
  }

  static #onAttack(event, target) {
    return this.document.rollNpcAttack(target.closest("[data-item-id]")?.dataset.itemId);
  }

  static #onCombatAction(event, target) {
    return runCombatAction(this.document, target.dataset.combat);
  }

  static #onMorale() {
    return this.document.rollMorale();
  }

  static #onInstinct() {
    return this.document.rollInstinct();
  }

  static #onSkill() {
    return this.document.rollNpcSkill();
  }
}
