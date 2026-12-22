/** Calendar, travel and exploration: everything wwn.mjs needs to switch it on. */
import { SYSTEM, registerClock } from "./clock.mjs";
import { registerWeather } from "./weather.mjs";
import { registerLights } from "./lights.mjs";
import { PartyData } from "./party-data.mjs";
import { WwnPartySheet, openParty, promptDowntime } from "./party-sheet.mjs";
import { TimeBar, refreshBar } from "./time-bar.mjs";
import { CalendarApp, CalendarSettings } from "./calendar-app.mjs";
import { takeTurns } from "./dungeon.mjs";
import { activeParty } from "./regions.mjs";

export function registerTime() {
  registerClock();
  registerWeather();
  registerLights();

  game.settings.registerMenu(SYSTEM, "calendarMenu", {
    name: "WWN.Calendar.settings", label: "WWN.Calendar.settingsButton", hint: "WWN.Calendar.settingsHint",
    icon: "fa-solid fa-calendar-days", type: CalendarSettings, restricted: true
  });

  CONFIG.Actor.dataModels.party = PartyData;
  foundry.applications.apps.DocumentSheetConfig.registerSheet(Actor, SYSTEM, WwnPartySheet, {
    types: ["party"], makeDefault: true, label: "WWN.Sheet.party"
  });

  Object.assign(game.wwn.time, {
    openCalendar: () => CalendarApp.open(), openParty, openDungeon: () => TimeBar.showDungeon(), promptDowntime, takeTurns,
    get party() { return activeParty(); }
  });

  Hooks.once("ready", () => {
    const redrawing = (...ids) => foundry.utils.debounce(() => {
      refreshBar();
      for (const id of ids) {
        const app = foundry.applications.instances.get(id);
        if (app?.rendered) app.render();
      }
    }, 50);
    Hooks.on("wwn.timeRefresh", redrawing("wwn-calendar", "wwn-dungeon"));
    const redraw = redrawing("wwn-dungeon");
    for (const hook of ["createActor", "updateActor", "deleteActor", "updateItem", "createItem", "deleteItem"]) Hooks.on(hook, redraw);
    refreshBar();
  });
}
