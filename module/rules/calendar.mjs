/**
 * Calendar arithmetic, with no Foundry dependency. World time is a count of
 * seconds; time 0 is midnight at the start of a calendar's first year.
 *
 * A calendar is plain data:
 *   { id, name, yearZero, yearSuffix, firstWeekday, weekdays: [name],
 *     months: [{ name, days, leapDays }], leap: { rule, interval, start },
 *     hoursPerDay, seasons: [{ name, kind, month, day }] }
 * `yearZero` is the number of the first year, months are counted from 0 and
 * days of the month from 1. Season `kind` drives weather and daylight.
 */
export const MINUTE = 60;
export const HOUR = 3600;
export const SEASON_KINDS = ["spring", "summer", "autumn", "winter"];
export const LEAP_RULES = ["none", "interval", "gregorian"];

const mod = (n, m) => ((n % m) + m) % m;
const months = list => list.map(([name, days, leapDays]) => ({ name, days, leapDays: leapDays ?? days }));
const FOUR_SEASONS = (m1, m2, m3, m4, day = 1) => [
  { name: "Spring", kind: "spring", month: m1, day }, { name: "Summer", kind: "summer", month: m2, day },
  { name: "Autumn", kind: "autumn", month: m3, day }, { name: "Winter", kind: "winter", month: m4, day }
];
const WEEK = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export const CALENDARS = {
  // Weekdays match the real world: 1 January of year 1 was a Monday.
  gregorian: {
    id: "gregorian", name: "Gregorian", yearZero: 1, yearSuffix: "", firstWeekday: 0, weekdays: WEEK,
    months: months([
      ["January", 31], ["February", 28, 29], ["March", 31], ["April", 30], ["May", 31], ["June", 30],
      ["July", 31], ["August", 31], ["September", 30], ["October", 31], ["November", 30], ["December", 31]
    ]),
    leap: { rule: "gregorian", interval: 4, start: 4 }, hoursPerDay: 24, seasons: FOUR_SEASONS(2, 5, 8, 11, 20)
  },
  even: {
    id: "even", name: "Twelve even months", yearZero: 1, yearSuffix: "", firstWeekday: 0,
    weekdays: ["Firstday", "Secondday", "Thirdday", "Fourthday", "Fifthday", "Sixthday"],
    months: months([
      ["Early Spring", 30], ["High Spring", 30], ["Late Spring", 30], ["Early Summer", 30], ["High Summer", 30], ["Late Summer", 30],
      ["Early Autumn", 30], ["High Autumn", 30], ["Late Autumn", 30], ["Early Winter", 30], ["High Winter", 30], ["Late Winter", 30]
    ]),
    leap: { rule: "none", interval: 4, start: 4 }, hoursPerDay: 24, seasons: FOUR_SEASONS(0, 3, 6, 9)
  },
  moons: {
    id: "moons", name: "Thirteen moons", yearZero: 1, yearSuffix: "", firstWeekday: 0, weekdays: WEEK,
    months: months([
      ["Thaw Moon", 28], ["Seed Moon", 28], ["Rain Moon", 28], ["Flower Moon", 28], ["Honey Moon", 28], ["Sun Moon", 28], ["Hay Moon", 28],
      ["Grain Moon", 28], ["Fruit Moon", 28], ["Leaf Moon", 28], ["Frost Moon", 28], ["Long Moon", 28], ["Ice Moon", 28]
    ]),
    leap: { rule: "none", interval: 4, start: 4 }, hoursPerDay: 24, seasons: FOUR_SEASONS(0, 3, 7, 10)
  }
};

export const dayLength = cal => cal.hoursPerDay * HOUR;
const yearDays = cal => cal.months.reduce((n, m) => n + m.days, 0);
const leapExtra = cal => cal.months.reduce((n, m) => n + (m.leapDays ?? m.days) - m.days, 0);

export function isLeapYear(cal, year) {
  const { rule, interval, start } = cal.leap ?? {};
  if (rule === "gregorian") return mod(year, 4) === 0 && (mod(year, 100) !== 0 || mod(year, 400) === 0);
  if (rule === "interval") return mod(year - start, interval) === 0;
  return false;
}

/** Leap years from the calendar's first year up to, not including, `year`. */
function leapsBefore(cal, year) {
  const { rule, interval, start } = cal.leap ?? {};
  let upTo;
  if (rule === "gregorian") upTo = y => Math.floor((y - 1) / 4) - Math.floor((y - 1) / 100) + Math.floor((y - 1) / 400);
  else if (rule === "interval") upTo = y => Math.floor((y - 1 - start) / interval);
  else return 0;
  return upTo(year) - upTo(cal.yearZero);
}

function daysBeforeYear(cal, year) {
  return (year - cal.yearZero) * yearDays(cal) + leapsBefore(cal, year) * leapExtra(cal);
}

export function monthLength(cal, year, month) {
  const m = cal.months[month];
  return isLeapYear(cal, year) ? (m.leapDays ?? m.days) : m.days;
}

/** Whole days since time 0. */
export const dayIndex = (cal, time) => Math.floor(time / dayLength(cal));

/** Midnights crossed going from one time to another; negative when time runs back. */
export const daysCrossed = (cal, from, to) => dayIndex(cal, to) - dayIndex(cal, from);

/** The season in force on a date: the latest one to have started. */
export function seasonOf(cal, month, day) {
  const seasons = cal.seasons ?? [];
  if (!seasons.length) return -1;
  const at = s => s.month * 1000 + s.day;
  const now = month * 1000 + day;
  const order = seasons.map((s, i) => ({ i, at: at(s) })).sort((a, b) => a.at - b.at);
  return (order.filter(s => s.at <= now).at(-1) ?? order.at(-1)).i;
}

/** Break a world time into calendar parts. */
export function dateOf(cal, time) {
  const length = dayLength(cal);
  const index = Math.floor(time / length);
  const rest = Math.floor(time - index * length);
  let year = cal.yearZero + Math.floor(index / (yearDays(cal) || 1));
  while (daysBeforeYear(cal, year) > index) year--;
  while (daysBeforeYear(cal, year + 1) <= index) year++;
  const dayOfYear = index - daysBeforeYear(cal, year);
  let month = 0;
  let left = dayOfYear;
  while (month < cal.months.length - 1 && left >= monthLength(cal, year, month)) left -= monthLength(cal, year, month++);
  return {
    year, month, day: left + 1, dayOfYear, dayIndex: index,
    weekday: mod(index + (cal.firstWeekday ?? 0), cal.weekdays.length),
    hour: Math.floor(rest / HOUR), minute: Math.floor((rest % HOUR) / MINUTE), second: rest % MINUTE,
    season: seasonOf(cal, month, left + 1), leapYear: isLeapYear(cal, year)
  };
}

/** World time of a date. Days past the end of the month are pulled back to its last day. */
export function timeOf(cal, { year, month = 0, day = 1, hour = 0, minute = 0, second = 0 }) {
  let days = daysBeforeYear(cal, year);
  for (let m = 0; m < month; m++) days += monthLength(cal, year, m);
  days += Math.min(Math.max(1, day), monthLength(cal, year, month)) - 1;
  return days * dayLength(cal) + hour * HOUR + minute * MINUTE + second;
}

/** The month `delta` months away, rolling over years. */
export function shiftMonth(cal, year, month, delta) {
  const n = month + delta;
  return { year: year + Math.floor(n / cal.months.length), month: mod(n, cal.months.length) };
}

/** A month as weeks of day numbers, with null for the blanks before and after. */
export function monthGrid(cal, year, month) {
  const width = cal.weekdays.length;
  const lead = dateOf(cal, timeOf(cal, { year, month, day: 1 })).weekday;
  const cells = [...Array(lead).fill(null), ...Array.from({ length: monthLength(cal, year, month) }, (_, i) => i + 1)];
  while (cells.length % width) cells.push(null);
  return Array.from({ length: cells.length / width }, (_, i) => cells.slice(i * width, (i + 1) * width));
}

/** Seconds from `time` to the next time the clock reads `hour`; always more than zero. */
export function secondsUntilHour(cal, time, hour) {
  return mod(hour * HOUR - time - 1, dayLength(cal)) + 1;
}

export function formatTime({ hour, minute }, twelveHour = false) {
  const mm = String(minute).padStart(2, "0");
  if (!twelveHour) return `${String(hour).padStart(2, "0")}:${mm}`;
  return `${hour % 12 || 12}:${mm} ${hour < 12 ? "AM" : "PM"}`;
}

export function formatDate(cal, date, { weekday = true } = {}) {
  const year = `${date.year}${cal.yearSuffix ? ` ${cal.yearSuffix}` : ""}`;
  return `${weekday ? `${cal.weekdays[date.weekday]}, ` : ""}${date.day} ${cal.months[date.month].name} ${year}`;
}

const DAYLIGHT = { spring: [6.5, 18.5], summer: [5, 21], autumn: [6.5, 18.5], winter: [8, 16.5] };

/** Sunrise and sunset as hours of the day. */
export function daylight(cal, date) {
  const [rise, set] = DAYLIGHT[cal.seasons?.[date.season]?.kind] ?? DAYLIGHT.spring;
  const scale = cal.hoursPerDay / 24;
  return { rise: rise * scale, set: set * scale };
}

/** "night", "dawn", "day" or "dusk". */
export function dayPhase(cal, date) {
  const { rise, set } = daylight(cal, date);
  const now = date.hour + date.minute / 60;
  if (Math.abs(now - rise) <= 0.5) return "dawn";
  if (Math.abs(now - set) <= 0.5) return "dusk";
  return now > rise && now < set ? "day" : "night";
}

/** Problems with a custom calendar, as language keys; empty when it can be used. */
export function calendarProblems(cal) {
  const out = [];
  const whole = n => Number.isInteger(n);
  if (!cal?.name?.trim()) out.push("WWN.Time.problem.name");
  if (!cal?.weekdays?.length || cal.weekdays.some(w => !w)) out.push("WWN.Time.problem.weekdays");
  if (!cal?.months?.length || cal.months.some(m => !m.name || !whole(m.days) || m.days < 1 || !whole(m.leapDays) || m.leapDays < m.days)) {
    out.push("WWN.Time.problem.months");
  }
  if (!whole(cal?.hoursPerDay) || cal.hoursPerDay < 1) out.push("WWN.Time.problem.hours");
  if (!whole(cal?.yearZero)) out.push("WWN.Time.problem.year");
  if (cal?.leap?.rule === "interval" && !(whole(cal.leap.interval) && cal.leap.interval >= 2 && whole(cal.leap.start))) out.push("WWN.Time.problem.leap");
  if (cal?.seasons?.some(s => !(s.month >= 0 && s.month < (cal.months?.length ?? 0)))) out.push("WWN.Time.problem.seasons");
  return out;
}

/** The same calendar in the shape Foundry's own CalendarData expects. */
export function toCoreConfig(cal) {
  const seasons = [...(cal.seasons ?? [])];
  const end = i => {
    const next = seasons.map((s, n) => ({ ...s, n })).sort((a, b) => a.month - b.month || a.day - b.day);
    const at = next.findIndex(s => s.n === i);
    const after = next[(at + 1) % next.length];
    if (after.day > 1) return { month: after.month, day: after.day - 1 };
    const month = mod(after.month - 1, cal.months.length);
    return { month, day: cal.months[month].days };
  };
  return {
    name: cal.name, description: "",
    years: {
      yearZero: cal.yearZero, firstWeekday: cal.firstWeekday ?? 0,
      leapYear: cal.leap?.rule === "none" || !cal.leap ? null : { leapStart: Math.max(cal.leap.start ?? 4, cal.yearZero), leapInterval: cal.leap.interval ?? 4 }
    },
    months: { values: cal.months.map((m, i) => ({ name: m.name, abbreviation: m.name.slice(0, 3), ordinal: i + 1, days: m.days, leapDays: m.leapDays ?? m.days })) },
    days: {
      values: cal.weekdays.map((name, i) => ({ name, abbreviation: name.slice(0, 3), ordinal: i + 1 })),
      daysPerYear: yearDays(cal), hoursPerDay: cal.hoursPerDay, minutesPerHour: 60, secondsPerMinute: 60
    },
    seasons: seasons.length
      ? { values: seasons.map((s, i) => ({ name: s.name, abbreviation: s.name.slice(0, 3), monthStart: s.month + 1, dayStart: s.day, monthEnd: end(i).month + 1, dayEnd: end(i).day })) }
      : null
  };
}
