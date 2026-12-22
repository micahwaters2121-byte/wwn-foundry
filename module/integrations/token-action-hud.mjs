/**
 * Token Action HUD Core support, built in so no separate system module is needed.
 * The HUD's base classes arrive with its API, so ours are defined then.
 */
import {
  HUD_GROUPS, HUD_LAYOUT, ITEM_ACTIONS, actorActions, groupActions, groupCounters, runHudAction
} from "./hud-actions.mjs";

/** Works with every 2.x release of Token Action HUD Core. */
const REQUIRED_CORE = "2";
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

export function registerTokenActionHud() {
  Hooks.once("tokenActionHudCoreApiReady", core => {
    Hooks.callAll("tokenActionHudSystemReady", {
      api: { requiredCoreModuleVersion: REQUIRED_CORE, SystemManager: hudSystemManager(core.api) }
    });
  });
}
