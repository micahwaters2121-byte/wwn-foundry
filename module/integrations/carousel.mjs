/**
 * TheRipper93's Carousel Combat Tracker (combat-tracker-dock): shows WWN stats
 * on its portraits and keeps "Hide enemy information" in force there.
 */
import { isSecretCreature } from "../secrecy.mjs";

const SYSTEM = "wwn-auto";
const MODULE_ID = "combat-tracker-dock";

/** Stats listed in a portrait's tooltip, as paths under actor.system. Paths an actor lacks are skipped. */
export const CAROUSEL_ATTRIBUTES = [
  { attr: "hp.value", icon: "fas fa-heart", units: "WWN.HP" },
  { attr: "ac", icon: "fas fa-shield", units: "WWN.AC" },
  { attr: "attackBonus", icon: "fas fa-sword", units: "WWN.AttackBonus" },
  { attr: "strain.value", icon: "fas fa-heart-pulse", units: "WWN.Strain" },
  { attr: "effort.available", icon: "fas fa-sparkles", units: "WWN.Effort.label" },
  { attr: "move", icon: "fas fa-person-running", units: "WWN.Move" },
  { attr: "save", icon: "fas fa-shield-halved", units: "WWN.Save.label" },
  { attr: "morale", icon: "fas fa-flag", units: "WWN.NPC.morale" }
];

/** True when this user must not see the combatant's numbers. */
function isHidden(combatant) {
  return !game.user.isGM && isSecretCreature(combatant?.actor);
}

/** The line under a portrait's name in the tooltip. */
export function describeActor(actor) {
  if (actor?.type === "character") {
    const classes = actor.items.filter(i => i.type === "class").map(i => i.name).join("/");
    return [game.i18n.format("WWN.Carousel.level", { level: actor.system.level }), classes].filter(Boolean).join(" ");
  }
  if (actor?.type === "npc") {
    return [game.i18n.format("WWN.Carousel.hd", { hd: actor.system.hd }), actor.system.creatureType].filter(Boolean).join(" ");
  }
  return null;
}

/** The module's portrait class with our initiative display and secrecy. */
export function wwnPortrait(Base) {
  return class WwnCombatantPortrait extends Base {
    /** Owner-level details stay hidden for secret creatures even if a player was given Observer. */
    get hasPermission() {
      return isHidden(this.combatant) ? false : super.hasPermission;
    }

    getDescription() {
      return isHidden(this.combatant) ? null : describeActor(this.actor);
    }

    /** A d8, without the hundredths that only break ties. */
    getInitiativeDisplay() {
      const value = this.combatant?.initiative;
      return {
        value: Number.isFinite(value) ? String(Math.floor(value)) : null,
        icon: "fas fa-dice-d8",
        rollIcon: "fas fa-dice-d8"
      };
    }

    async getData() {
      const turn = await super.getData();
      if (!turn || !isHidden(this.combatant)) return turn;
      turn.initiative = null;
      turn.initiativeData = { ...turn.initiativeData, value: "" };
      turn.isInitiativeNaN = true;
      return turn;
    }
  };
}

function configure(config) {
  if (!config?.CombatantPortrait) return;
  config.CombatantPortrait = wwnPortrait(config.CombatantPortrait);
  const stock = config.defaultAttributesConfig;
  config.defaultAttributesConfig = () => ({
    ...stock?.(),
    [SYSTEM]: CAROUSEL_ATTRIBUTES.map(a => ({ ...a, units: game.i18n.localize(a.units) }))
  });
}

export function registerCarousel() {
  // The module announces its classes at init, before it builds any portrait.
  if (CONFIG.combatTrackerDock) configure(CONFIG.combatTrackerDock);
  else Hooks.once(`${MODULE_ID}-init`, configure);

  // Redraw when the GM switches enemy information on or off mid-fight.
  const refresh = setting => {
    if (setting.key === `${SYSTEM}.hideEnemyInfo`) ui.combatDock?.updateCombatants?.();
  };
  Hooks.on("createSetting", refresh);
  Hooks.on("updateSetting", refresh);
}
