/**
 * The world clock: which calendar is in use, moving time forward, and the small
 * API other parts of the system use (`game.wwn.time`).
 *
 * Foundry's own world time is the only clock. Everything that spends time calls
 * `advance`, and everything that reacts to it listens for "wwn.timePassed",
 * which is not fired when the GM merely corrects the date.
 */
import {
  CALENDARS, HOUR, MINUTE, dateOf, dayLength, daysCrossed, formatDate, formatTime, secondsUntilHour, timeOf, toCoreConfig, calendarProblems
} from "../rules/calendar.mjs";

export const SYSTEM = "wwn-auto";
const WAKE_HOUR = 6;
const REST_HOURS = 8;

export const setting = key => game.settings.get(SYSTEM, key);
export const saveSetting = (key, value) => game.settings.set(SYSTEM, key, value);

/** The calendar the world uses. */
export function calendar() {
  const id = setting("calendarId");
  if (id === "custom") {
    const custom = setting("customCalendar");
    if (!calendarProblems(custom).length) return custom;
  }
  return CALENDARS[id] ?? CALENDARS.gregorian;
}

export const now = () => game.time.worldTime;
export const today = () => dateOf(calendar(), now());
export const clockText = (date = today()) => formatTime(date, setting("twelveHour"));
export const format = (time = now()) => {
  const date = dateOf(calendar(), time);
  return `${formatDate(calendar(), date)}, ${clockText(date)}`;
};

/** Seconds in a span such as { days: 2, hours: 3 }, or a plain number of seconds. */
export function toSeconds(span) {
  if (typeof span === "number") return Math.round(span);
  const { days = 0, hours = 0, minutes = 0, seconds = 0 } = span ?? {};
  return Math.round(days * dayLength(calendar()) + hours * HOUR + minutes * MINUTE + seconds);
}

/**
 * Move the world clock. GM only.
 * @param {number|{days?:number,hours?:number,minutes?:number,seconds?:number}} span
 * @param {{reason?:string}} [options]  what the time was spent on, passed to "wwn.timePassed"
 */
export async function advance(span, { reason = "other" } = {}) {
  const seconds = toSeconds(span);
  if (!seconds) return now();
  if (!game.user.isGM) {
    ui.notifications.warn(game.i18n.localize("WWN.Time.gmOnly"));
    return now();
  }
  return game.time.advance(seconds, { wwnReason: reason });
}

/** Correct the date without any time passing. GM only. */
export async function setDate(date) {
  if (!game.user.isGM) return now();
  return game.time.set(timeOf(calendar(), date), { wwnSetDate: true });
}

const untilMorning = time => secondsUntilHour(calendar(), time, Math.min(WAKE_HOUR, calendar().hoursPerDay - 1));

/** Seconds a night's rest takes: until morning, or eight hours for a late night or a rest by day. */
export function restSeconds(time = now()) {
  const wait = untilMorning(time);
  return wait > 14 * HOUR ? REST_HOURS * HOUR : Math.max(REST_HOURS * HOUR, wait);
}

/**
 * Seconds from making camp to breaking it: always the next morning, however
 * early the party stops. A camp already under way just runs on to morning.
 */
export function campSeconds(time = now(), { resumed = false } = {}) {
  const wait = untilMorning(time);
  if (resumed) return wait > 20 * HOUR ? REST_HOURS * HOUR : wait;
  return Math.max(REST_HOURS * HOUR, wait);
}

let resting = false;

/** One night passes. Further rests that same morning don't move the clock again. */
export async function passNight() {
  const last = setting("lastRest");
  const since = now() - (last ?? -Infinity);
  if (resting || (last !== null && since >= 0 && since < 4 * HOUR)) return false;
  resting = true;
  try {
    await advance(restSeconds(), { reason: "rest" });
    await saveSetting("lastRest", now());
  } finally {
    resting = false;
  }
  return true;
}

/** A player rested from their sheet: ask the GM before moving everyone's clock. */
async function askToPassNight({ name }) {
  if (setting("restAdvances") === "never") return false;
  const last = setting("lastRest");
  if (resting || (last !== null && now() - last >= 0 && now() - last < 4 * HOUR)) return false;
  const ok = await foundry.applications.api.DialogV2.confirm({
    window: { title: game.i18n.localize("WWN.Rest.night"), icon: "fa-solid fa-bed" },
    content: `<div class="wwn-auto wwn-dialog"><p class="hint">${game.i18n.format("WWN.Time.restAsk", { name: foundry.utils.escapeHTML(name) })}</p></div>`,
    rejectClose: false
  });
  return ok ? passNight() : false;
}

/** Tell Foundry's own time display about the calendar, so other modules agree on the date. */
function installCalendar() {
  const Base = foundry.data.CalendarData;
  if (!Base) return;
  const cal = calendar();
  class WwnCalendar extends Base {
    timeToComponents(time = 0) {
      const d = dateOf(cal, time);
      return {
        year: d.year - cal.yearZero, day: d.dayOfYear, hour: d.hour, minute: d.minute, second: d.second,
        month: d.month, dayOfMonth: d.day - 1, dayOfWeek: d.weekday, season: Math.max(0, d.season), leapYear: d.leapYear
      };
    }

    componentsToTime({ year = 0, day, month, dayOfMonth = 0, hour = 0, minute = 0, second = 0 } = {}) {
      const start = timeOf(cal, { year: year + cal.yearZero, month: day === undefined ? (month ?? 0) : 0 });
      return start + (day ?? dayOfMonth) * dayLength(cal) + hour * HOUR + minute * MINUTE + second;
    }
  }
  try {
    CONFIG.time.worldCalendarConfig = toCoreConfig(cal);
    CONFIG.time.worldCalendarClass = WwnCalendar;
    game.time.initializeCalendar();
  } catch (err) {
    console.warn("wwn-auto | Foundry's own calendar could not be set up; the WWN time bar still works.", err);
  }
}

/** Redraw everything that shows the date. */
export function refreshTime() {
  Hooks.callAll("wwn.timeRefresh");
}

export function registerClock() {
  const world = (key, type, def, onChange = refreshTime) =>
    game.settings.register(SYSTEM, key, { scope: "world", config: false, type, default: def, onChange });
  const calendarChanged = () => { installCalendar(); refreshTime(); };
  world("calendarId", String, "gregorian", calendarChanged);
  world("customCalendar", Object, {}, calendarChanged);
  world("weatherLog", Object, {});
  world("calendarNotes", Object, {});
  world("regions", Array, []);
  world("activeParty", String, "");
  world("climate", String, "temperate");
  world("dungeon", Object, {});
  game.settings.register(SYSTEM, "lastRest", { scope: "world", config: false, type: Object, default: null });

  const option = (key, data) => game.settings.register(SYSTEM, key, {
    name: `WWN.Time.settings.${key}.name`, hint: `WWN.Time.settings.${key}.hint`, config: true, onChange: refreshTime, ...data
  });
  option("showTimeBar", { scope: "client", type: Boolean, default: true });
  option("restAdvances", {
    scope: "world", type: String, default: "ask",
    choices: { ask: "WWN.Time.settings.restAdvances.ask", never: "WWN.Time.settings.restAdvances.never" }
  });
  option("rollWeather", { scope: "world", type: Boolean, default: true });
  option("tempUnit", { scope: "client", type: String, default: "F", choices: { F: "WWN.Time.settings.tempUnit.f", C: "WWN.Time.settings.tempUnit.c" } });
  option("twelveHour", { scope: "client", type: Boolean, default: true });

  installCalendar();

  game.wwn ??= {};
  game.wwn.time = {
    get now() { return now(); },
    get calendar() { return calendar(); },
    date: (time = now()) => dateOf(calendar(), time),
    format, advance, setDate
  };

  if (CONFIG.queries) CONFIG.queries[`${SYSTEM}.passNight`] = askToPassNight;

  Hooks.on("updateWorldTime", (worldTime, delta, options = {}) => {
    if (options.wwnSetDate) Hooks.callAll("wwn.dateSet", { to: worldTime });
    else if (delta) {
      const from = worldTime - delta;
      Hooks.callAll("wwn.timePassed", {
        seconds: delta, days: daysCrossed(calendar(), from, worldTime), from, to: worldTime, reason: options.wwnReason ?? "other"
      });
    }
    refreshTime();
  });

  // A night's rest from a character sheet. Camping with the party moves the clock itself.
  Hooks.on("wwn.rest", ({ actor, party }) => {
    if (party || setting("restAdvances") === "never") return;
    if (game.user.isGM) return passNight();
    game.users.activeGM?.query(`${SYSTEM}.passNight`, { name: actor?.name ?? game.user.name }, { timeout: 120000 })
      .catch(err => console.warn("wwn-auto | The GM did not answer the rest request.", err));
  });
}
