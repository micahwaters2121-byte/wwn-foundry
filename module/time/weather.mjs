/** Rolls each day's weather as the calendar moves, and answers what it is now. */
import { CONDITIONS, formatTemp, rollWeather, weatherEffects } from "../rules/weather.mjs";
import { dateOf, dayIndex, dayLength, dayPhase } from "../rules/calendar.mjs";
import { calendar, now, saveSetting, setting, today } from "./clock.mjs";
import { currentRegion } from "./regions.mjs";
import { isLeadGM } from "../lead-window.mjs";

const KEEP_DAYS = 400;
const MAX_CATCH_UP = 60;

export const currentClimate = () => currentRegion()?.climate || setting("climate");
export const weatherOn = index => setting("weatherLog")[index] ?? null;
export const weatherNow = () => weatherOn(dayIndex(calendar(), now()));

/** Icon, label and temperature for display. */
export function describeWeather(weather, date = today()) {
  if (!weather) return null;
  const c = CONDITIONS[weather.key] ?? CONDITIONS.clear;
  const night = dayPhase(calendar(), date) === "night";
  return {
    key: weather.key,
    icon: `fa-solid ${night && c.nightIcon ? c.nightIcon : c.icon}`,
    label: game.i18n.localize(`WWN.Weather.${weather.key}`),
    temp: formatTemp(weather.temp, setting("tempUnit")),
    ...weatherEffects(weather)
  };
}

function roll(index, previous) {
  const cal = calendar();
  const date = dateOf(cal, index * dayLength(cal));
  return rollWeather({ climate: currentClimate(), season: cal.seasons?.[date.season]?.kind ?? "spring", previous });
}

/** Roll the days in a range that have no weather yet. */
async function fill(from, to) {
  const log = { ...setting("weatherLog") };
  let changed = false;
  for (let i = Math.max(from, to - MAX_CATCH_UP); i <= to; i++) {
    if (log[i]) continue;
    log[i] = roll(i, log[i - 1]?.key ?? null);
    changed = true;
  }
  if (!changed) return;
  const kept = Object.entries(log).filter(([i]) => Math.abs(to - Number(i)) <= KEEP_DAYS);
  await saveSetting("weatherLog", Object.fromEntries(kept));
}

export async function setWeather(index, weather) {
  return saveSetting("weatherLog", { ...setting("weatherLog"), [index]: weather });
}

export function rerollWeather(index = dayIndex(calendar(), now())) {
  return setWeather(index, roll(index, null));
}

export function registerWeather() {
  const active = () => isLeadGM() && setting("rollWeather");
  Hooks.on("wwn.timePassed", ({ from, to }) => {
    if (!active()) return;
    const cal = calendar();
    fill(Math.min(dayIndex(cal, from), dayIndex(cal, to)), dayIndex(cal, to));
  });
  const ensureToday = () => { if (active()) fill(dayIndex(calendar(), now()), dayIndex(calendar(), now())); };
  Hooks.on("wwn.dateSet", ensureToday);
  Hooks.once("ready", ensureToday);
}
