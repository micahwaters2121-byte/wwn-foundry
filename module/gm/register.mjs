/** Hooks up the GM tools: faction documents, settings, and the ways to open the window. */
import { FactionData } from "../data/actor-faction.mjs";
import { AssetData, FactionGoalData, FactionTagData } from "../data/faction-items.mjs";
import { WwnFactionSheet } from "../faction/sheet.mjs";
import { FactionTurnApp, registerFactionTurnSetting } from "../faction/turn-app.mjs";
import { GmTools, registerGmScreenSetting } from "./tools-app.mjs";

const T = "systems/wwn-auto/templates";
export const GM_PARTIALS = [
  `${T}/faction/attack-form.hbs`, `${T}/faction/expand-form.hbs`, `${T}/faction/item-fields.hbs`, `${T}/gm/sections.hbs`, `${T}/gm/hazards.hbs`
];

/** Buttons at the top of a sidebar directory, each opening a tab. */
const DIRECTORY_BUTTONS = {
  renderActorDirectory: ["npc", "fa-solid fa-dragon"],
  renderJournalDirectory: ["generate", "fa-solid fa-map-location-dot"]
};

export function registerGmTools() {
  Object.assign(CONFIG.Actor.dataModels, { faction: FactionData });
  Object.assign(CONFIG.Item.dataModels, { asset: AssetData, factionTag: FactionTagData, factionGoal: FactionGoalData });
  foundry.applications.apps.DocumentSheetConfig.registerSheet(Actor, "wwn-auto", WwnFactionSheet, {
    types: ["faction"], makeDefault: true, label: "WWN.Sheet.faction"
  });
  registerFactionTurnSetting();
  registerGmScreenSetting();

  // For macros: CONFIG.WWN.openGmTools("treasure"), CONFIG.WWN.openFactionTurn().
  CONFIG.WWN.openGmTools = tab => GmTools.open(tab);
  CONFIG.WWN.openFactionTurn = () => (game.user.isGM ? new FactionTurnApp().render(true) : null);

  game.keybindings.register("wwn-auto", "gmTools", {
    name: "WWN.GM.title", hint: "WWN.GM.keyHint", restricted: true,
    editable: [{ key: "KeyG", modifiers: ["Shift"] }],
    onDown: () => { GmTools.open(); return true; }
  });

  // Keep the open windows current when a faction is edited on its sheet.
  const refresh = foundry.utils.debounce(() => {
    const tools = foundry.applications.instances.get("wwn-gm-tools");
    if (tools?.tab === "factions") tools.render();
    foundry.applications.instances.get("wwn-faction-turn")?.render();
  }, 100);
  for (const hook of ["createActor", "updateActor", "deleteActor"]) Hooks.on(hook, actor => actor.type === "faction" && refresh());
  for (const hook of ["createItem", "updateItem", "deleteItem"]) Hooks.on(hook, item => item.parent?.type === "faction" && refresh());

  // The Hazards tab acts on the selected or targeted tokens.
  const reselect = foundry.utils.debounce(() => {
    const tools = foundry.applications.instances.get("wwn-gm-tools");
    if (tools?.tab === "hazards") tools.render();
  }, 100);
  Hooks.on("controlToken", reselect);
  Hooks.on("targetToken", reselect);

  Hooks.on("getSceneControlButtons", controls => {
    const tools = controls.tokens?.tools;
    if (!tools) return;
    tools.wwnGmTools = {
      name: "wwnGmTools", title: "WWN.GM.title", icon: "fa-solid fa-hat-wizard", button: true, visible: game.user.isGM,
      order: Object.keys(tools).length, onChange: () => GmTools.open()
    };
  });

  for (const [hook, [tab, icon]] of Object.entries(DIRECTORY_BUTTONS)) {
    Hooks.on(hook, (app, html) => {
      if (!game.user.isGM) return;
      const root = html instanceof HTMLElement ? html : html[0];
      const bar = root?.querySelector(".header-actions");
      if (!bar || bar.querySelector(".wwn-gm-button")) return;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "wwn-gm-button";
      const i = document.createElement("i");
      i.className = icon;
      button.append(i, ` ${game.i18n.localize(`WWN.GM.tab.${tab}`)}`);
      button.addEventListener("click", () => GmTools.open(tab));
      bar.append(button);
    });
  }
}
