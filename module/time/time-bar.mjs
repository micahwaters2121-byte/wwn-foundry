/** The bar across the top of the screen: date, time, weather and what the party is doing. */
import { dayPhase, daylight, formatDate, secondsUntilHour } from "../rules/calendar.mjs";
import { roundMiles } from "../rules/travel.mjs";
import { SYSTEM, advance, calendar, clockText, now, setting, today } from "./clock.mjs";
import { F, L } from "./chat.mjs";
import { activeParty } from "./regions.mjs";
import { describeWeather, weatherNow } from "./weather.mjs";
import { conditions } from "./travel.mjs";
import { openParty } from "./party-sheet.mjs";
import { DungeonApp, dungeon, explorers, takeTurns, turnsUntilCheck } from "./dungeon.mjs";
import { describeLights } from "./lights.mjs";
import { CalendarApp } from "./calendar-app.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const PHASE_ICONS = { night: "fa-moon", dawn: "fa-mountain-sun", day: "fa-sun", dusk: "fa-mountain-sun" };

/** What the party is doing, for the second line of the bar. */
function activityLine() {
  const isGM = game.user.isGM;
  const d = dungeon();
  if (d.active) {
    const lit = explorers().flatMap(a => describeLights(a).filter(l => l.lit));
    const burning = lit.filter(l => l.turns != null).map(l => l.turns);
    const until = turnsUntilCheck(d);
    return {
      icon: "fa-dungeon", action: "openDungeon",
      items: [
        d.name, F("WWN.Bar.turn", { turn: d.turn }),
        lit.length ? (burning.length ? F("WWN.Bar.lights", { count: lit.length, turns: Math.min(...burning) }) : F("WWN.Bar.lightsForever", { count: lit.length })) : L("WWN.Bar.noLight"),
        isGM && until !== null ? F("WWN.Bar.check", { turns: until }) : ""
      ].filter(Boolean),
      warn: !lit.length
    };
  }
  const party = activeParty();
  if (!party) return null;
  const t = party.system.travel;
  const c = conditions(party);
  if (!c.region && !t.distance) return null;
  return {
    icon: "fa-route", action: "openParty",
    items: [
      c.region?.name, L(`WWN.Terrain.${t.terrain}`), F("WWN.Bar.pace", { mph: roundMiles(c.mph) }),
      t.distance ? F("WWN.Bar.journey", { miles: roundMiles(t.miles), total: t.distance }) : "",
      isGM && c.danger ? F("WWN.Travel.checkDie", { die: c.danger }) : ""
    ].filter(Boolean)
  };
}

export class TimeBar extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "wwn-time-bar",
    tag: "section",
    classes: ["wwn-auto", "wwn-time-bar"],
    window: { frame: false, positioned: false },
    actions: {
      openCalendar: () => CalendarApp.open(),
      openParty: () => openParty(),
      openDungeon: () => TimeBar.showDungeon(),
      advance: TimeBar.#onAdvance,
      nextTurn: () => takeTurns(1),
      toDawn: () => TimeBar.#toHour("rise"),
      toDusk: () => TimeBar.#toHour("set")
    }
  };

  static PARTS = { bar: { template: `systems/${SYSTEM}/templates/time/time-bar.hbs` } };

  /** Sit at the top of Foundry's interface, between its left and right columns. */
  _insertElement(element) {
    document.getElementById(this.id)?.remove();
    const top = document.getElementById("ui-top");
    if (top) {
      // The Carousel Combat Tracker sits flush with the top edge, so go below it.
      const dock = top.querySelector("#combat-dock");
      return dock ? dock.after(element) : top.prepend(element);
    }
    element.classList.add("floating");
    (document.getElementById("interface") ?? document.body).append(element);
  }

  async _prepareContext() {
    const cal = calendar();
    const date = today();
    const phase = dayPhase(cal, date);
    const { rise, set } = daylight(cal, date);
    const pct = h => Math.round((h / cal.hoursPerDay) * 1000) / 10;
    return {
      isGM: game.user.isGM,
      date: formatDate(cal, date),
      season: cal.seasons?.[date.season]?.name ?? "",
      time: clockText(date),
      phase: L(`WWN.Phase.${phase}`),
      phaseIcon: `fa-solid ${PHASE_ICONS[phase]}`,
      weather: describeWeather(weatherNow(), date),
      rise: pct(rise), set: pct(set), at: pct(date.hour + date.minute / 60),
      inDungeon: dungeon().active,
      activity: activityLine()
    };
  }

  static #onAdvance(event, target) {
    const minutes = Number(target.dataset.minutes);
    return advance({ minutes: event.shiftKey ? -minutes : minutes }, { reason: "manual" });
  }

  static #toHour(edge) {
    const hour = daylight(calendar(), today())[edge];
    return advance(secondsUntilHour(calendar(), now(), hour), { reason: "manual" });
  }

  static showDungeon() {
    const app = foundry.applications.instances.get("wwn-dungeon") ?? new DungeonApp();
    return app.render({ force: true });
  }
}

let bar = null;

export function refreshBar() {
  if (!setting("showTimeBar")) {
    bar?.close({ animate: false });
    bar = null;
    return;
  }
  bar ??= new TimeBar();
  bar.render({ force: true });
}
