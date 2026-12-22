/**
 * Token Action HUD Core support, built in so no separate system module is needed.
 * The HUD's base classes arrive with its API, so ours are defined then.
 */
import {
  HUD_GROUPS, HUD_LAYOUT, ITEM_ACTIONS, actorActions, groupActions, groupCounters, runHudAction
} from "./hud-actions.mjs";

/** Works with every 2.x release of Token Action HUD Core. */
const REQUIRED_CORE = "2";
const CORE_ID = "token-action-hud-core";
const SUPPORTED = ["character", "npc"];

/** The default tabs and groups, with names in the player's language. */
export function hudDefaults() {
  const group = id => {
    const name = game.i18n.localize(HUD_GROUPS[id]);
    return { id, name, listName: name, type: "system" };
  };
  return {
    layout: HUD_LAYOUT.map(tab => ({
      nestId: tab.id, id: tab.id, name: game.i18n.localize(tab.name),
      groups: tab.groups.map(id => ({ ...group(id), nestId: `${tab.id}_${id}` }))
    })),
    groups: Object.keys(HUD_GROUPS).map(group)
  };
}

/** Our system manager, built on the classes Token Action HUD Core provides. */
export function hudSystemManager(api) {
  class WwnActionHandler extends api.ActionHandler {
    /** @override */
    async buildSystemActions() {
      const actors = (this.actor ? [this.actor] : this.actors ?? []).filter(Boolean);
      if (!actors.length || !actors.every(a => SUPPORTED.includes(a.type))) return;
      const actions = this.actor ? actorActions(this.actor) : groupActions(actors);
      for (const [id, list] of Object.entries(actions)) this.addActions(list, { id, type: "system" });
      if (!this.actor) return;
      for (const [id, text] of Object.entries(groupCounters(this.actor))) {
        this.addGroupInfo({ id, type: "system", info: { info1: { text } } });
      }
    }
  }

  class WwnRollHandler extends api.RollHandler {
    /** @override */
    async handleActionClick() {
      const action = this.action?.system;
      if (!action?.actionType) return;
      if (this.actor && ITEM_ACTIONS.includes(action.actionType) && this.isRenderItem()) {
        this.renderItem(this.actor, action.actionId);
        return;
      }
      const actors = (this.actor ? [this.actor] : this.actors ?? []).filter(Boolean);
      const tokens = (this.actor ? [this.token] : this.tokens ?? []).filter(Boolean);
      await runHudAction(action, actors, tokens);
      // The HUD doesn't notice an effect being switched on or off by itself.
      if (["effect", "condition"].includes(action.actionType)) Hooks.callAll("forceUpdateTokenActionHud");
    }
  }

  return class WwnSystemManager extends api.SystemManager {
    /** @override */
    getActionHandler() {
      return new WwnActionHandler();
    }

    /** @override */
    getAvailableRollHandlers() {
      return { core: game.system.title };
    }

    /** @override */
    getRollHandler() {
      return new WwnRollHandler();
    }

    /** @override */
    async registerDefaults() {
      return hudDefaults();
    }
  };
}

/** Where Token Action HUD puts itself until it is dragged, and again after "reset position". */
const CORE_DEFAULT = { top: 80, left: 150 };
const GAP = 16;

/**
 * A default spot clear of the scene navigation and of anything along the top of
 * the screen: just above the hotbar, right of Foundry's left column. The HUD
 * opens upward from there, so with "Direction" set to down it stays near the top.
 * @param {object} o
 * @param {{width:number, height:number}} o.screen
 * @param {{width:number, height:number}} o.hud
 * @param {number} o.columnRight   right edge of the left column
 * @param {number} o.hotbarTop
 * @param {boolean} o.opensDown
 */
export function hudDefaultSpot({ screen, hud, columnRight, hotbarTop, opensDown }) {
  const left = Math.max(GAP, Math.min(columnRight + GAP, screen.width - hud.width - GAP));
  return { left, top: opensDown ? CORE_DEFAULT.top : Math.max(GAP, hotbarTop - hud.height - GAP) };
}

/** Move the HUD to our default spot, unless this user has dragged it or uses a docked style. */
function placeHud(hud) {
  const element = hud.element;
  if (!element || hud.isDocked) return;
  const saved = hud.hudPosition;
  if (saved && !(saved.top === CORE_DEFAULT.top && saved.left === CORE_DEFAULT.left)) return;
  const edge = (selector, side) => {
    const rect = document.querySelector(selector)?.getBoundingClientRect();
    return rect?.width ? rect[side] : null;
  };
  const { top, left } = hudDefaultSpot({
    screen: { width: window.innerWidth, height: window.innerHeight },
    hud: element.getBoundingClientRect(),
    columnRight: edge("#ui-left", "right") ?? CORE_DEFAULT.left,
    hotbarTop: edge("#hotbar", "top") ?? window.innerHeight,
    opensDown: game.settings.get(CORE_ID, "direction") === "down"
  });
  Object.assign(element.style, { top: `${top}px`, left: `${left}px` });
  hud.topPos = top; // decides whether its groups open up or down
}

/**
 * Drop tooltips that only repeat the text on their button, and open the rest
 * upward so they don't cover the next button.
 */
export function tidyTooltips(root) {
  // While the HUD is unlocked its tooltips wait in data-tooltip-disabled.
  for (const attribute of ["data-tooltip", "data-tooltip-disabled"]) {
    for (const el of root.querySelectorAll(`[${attribute}]`)) {
      const label = el.classList.contains("tah-info") ? el : el.querySelector(".tah-button-text");
      if (!label) continue;
      // The HUD wraps even plain names in markup.
      const tip = foundry.utils.parseHTML(`<div>${el.getAttribute(attribute)}</div>`).textContent;
      if (label.textContent.trim().toLowerCase() === tip.trim().toLowerCase()) el.removeAttribute(attribute);
      else el.setAttribute("data-tooltip-direction", "UP");
    }
  }
}

/** Adjust the HUD each time it positions itself or redraws. */
function adjustHud() {
  const hud = game.tokenActionHud;
  const setPosition = hud.setPosition;
  hud.setPosition = function(...args) {
    const result = setPosition.apply(this, args);
    placeHud(this);
    return result;
  };
  Hooks.on("renderTokenActionHud", () => {
    placeHud(hud);
    // "Name only" is a choice to see names in tooltips, so leave those be.
    if (hud.element && game.settings.get(CORE_ID, "tooltips") !== "nameOnly") tidyTooltips(hud.element);
  });
}

export function registerTokenActionHud() {
  Hooks.once("tokenActionHudReady", adjustHud);
  Hooks.once("tokenActionHudCoreApiReady", core => {
    Hooks.callAll("tokenActionHudSystemReady", {
      api: { requiredCoreModuleVersion: REQUIRED_CORE, SystemManager: hudSystemManager(core.api) }
    });
  });
}
