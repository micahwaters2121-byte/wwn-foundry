/** The full calendar: a month at a time, with weather, notes and the GM's date tools. */
import { CALENDARS, LEAP_RULES, SEASON_KINDS, calendarProblems, dateOf, dayLength, formatDate, formatTime, monthGrid, shiftMonth, timeOf } from "../rules/calendar.mjs";
import { CLIMATES, CONDITIONS } from "../rules/weather.mjs";
import { SYSTEM, advance, calendar, clockText, saveSetting, setDate, setting, today } from "./clock.mjs";
import { F, L } from "./chat.mjs";
import { describeWeather, rerollWeather, setWeather, weatherOn } from "./weather.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const NOON = 12 / 24;

const clock24 = () => formatTime(today());
const notesOn = index => (setting("calendarNotes")[index] ?? []).filter(n => game.user.isGM || !n.secret);

export class CalendarApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "wwn-calendar",
    classes: ["wwn-auto", "wwn-app", "wwn-calendar"],
    position: { width: 760, height: 620 },
    window: { title: "WWN.Calendar.title", icon: "fa-solid fa-calendar-days", resizable: true },
    actions: {
      month: CalendarApp.#onMonth,
      today: CalendarApp.#onToday,
      pickDay: CalendarApp.#onPickDay,
      setDate: CalendarApp.#onSetDate,
      advance: CalendarApp.#onAdvance,
      reroll: CalendarApp.#onReroll,
      addNote: CalendarApp.#onAddNote,
      deleteNote: CalendarApp.#onDeleteNote,
      settings: () => new CalendarSettings().render({ force: true })
    }
  };

  static PARTS = { body: { template: `systems/${SYSTEM}/templates/time/calendar.hbs`, scrollable: [".day-panel"] } };

  static open() {
    const app = foundry.applications.instances.get("wwn-calendar") ?? new CalendarApp();
    return app.render({ force: true });
  }

  /** The month on show and the day picked, following today until the user moves away. */
  #view = null;
  #picked = null;
  /** Half-typed values, kept when the clock redraws the window. */
  #typed = { noteText: "", amount: "1", unit: "days" };

  async _prepareContext() {
    const cal = calendar();
    const date = today();
    const view = this.#view ?? { year: date.year, month: date.month };
    // Another calendar may have fewer months than the one the view was set in.
    view.month = Math.min(view.month, cal.months.length - 1);
    const pickedIndex = this.#picked ?? date.dayIndex;
    const picked = dateOf(cal, pickedIndex * dayLength(cal));
    const noon = { ...date, hour: Math.floor(cal.hoursPerDay * NOON), minute: 0 };
    const first = dateOf(cal, timeOf(cal, { ...view, day: 1 })).dayIndex;
    const isGM = game.user.isGM;
    const weather = weatherOn(pickedIndex);
    // Players don't see weather that hasn't happened yet.
    const visible = index => (isGM || index <= date.dayIndex ? weatherOn(index) : null);
    return {
      isGM,
      calendarName: cal.name,
      heading: `${cal.months[view.month].name} ${view.year}${cal.yearSuffix ? ` ${cal.yearSuffix}` : ""}`,
      weekdays: cal.weekdays.map(w => ({ name: w, short: w.slice(0, 3) })),
      columns: cal.weekdays.length,
      weeks: monthGrid(cal, view.year, view.month).map(week => week.map(day => {
        if (!day) return null;
        const index = first + day - 1;
        return {
          day, index, isToday: index === date.dayIndex, isPicked: index === pickedIndex, past: index < date.dayIndex,
          weather: describeWeather(visible(index), noon), notes: notesOn(index).length
        };
      })),
      picked: {
        index: pickedIndex, label: formatDate(cal, picked), isToday: pickedIndex === date.dayIndex,
        season: cal.seasons?.[picked.season]?.name ?? "",
        weather: describeWeather(visible(pickedIndex), noon), weatherKey: weather?.key ?? "",
        notes: notesOn(pickedIndex)
      },
      conditions: Object.fromEntries(Object.keys(CONDITIONS).map(k => [k, `WWN.Weather.${k}`])),
      typed: this.#typed,
      time: clockText(date),
      units: { minutes: "WWN.Time.unit.minutes", hours: "WWN.Time.unit.hours", days: "WWN.Time.unit.days" }
    };
  }

  _onRender(context, options) {
    super._onRender(context, options);
    for (const name of Object.keys(this.#typed)) {
      this.element.querySelector(`[name=${name}]`)?.addEventListener("input", event => { this.#typed[name] = event.target.value; });
    }
    this.element.querySelector("select[name=weather]")?.addEventListener("change", event => {
      const index = context.picked.index;
      setWeather(index, { key: event.target.value, temp: weatherOn(index)?.temp ?? 55 });
    });
  }

  #value(name) {
    return this.element.querySelector(`[name=${name}]`)?.value ?? "";
  }

  static #onMonth(event, target) {
    const { year, month } = this.#view ?? today();
    this.#view = shiftMonth(calendar(), year, month, Number(target.dataset.delta));
    this.render();
  }

  static #onToday() {
    this.#view = null;
    this.#picked = null;
    this.render();
  }

  static #onPickDay(event, target) {
    this.#picked = Number(target.dataset.index);
    const { year, month } = dateOf(calendar(), this.#picked * dayLength(calendar()));
    this.#view = { year, month };
    this.render();
  }

  static async #onSetDate() {
    const { year, month, day } = dateOf(calendar(), (this.#picked ?? today().dayIndex) * dayLength(calendar()));
    const date = await promptDate({ year, month, day, clock: clock24() });
    if (!date) return;
    this.#view = null;
    this.#picked = null;
    await setDate(date);
  }

  static #onAdvance() {
    const amount = Number(this.#value("amount")) || 0;
    return advance({ [this.#value("unit")]: amount }, { reason: "manual" });
  }

  static #onReroll() {
    return rerollWeather(this.#picked ?? today().dayIndex);
  }

  static #onAddNote() {
    const text = this.#value("noteText").trim();
    if (!text) return;
    this.#typed.noteText = "";
    const index = this.#picked ?? today().dayIndex;
    const secret = this.element.querySelector("[name=noteSecret]").checked;
    const notes = setting("calendarNotes");
    return saveSetting("calendarNotes", { ...notes, [index]: [...(notes[index] ?? []), { id: foundry.utils.randomID(), text, secret }] });
  }

  static #onDeleteNote(event, target) {
    const index = this.#picked ?? today().dayIndex;
    const notes = { ...setting("calendarNotes") };
    notes[index] = (notes[index] ?? []).filter(n => n.id !== target.dataset.note);
    if (!notes[index].length) delete notes[index];
    return saveSetting("calendarNotes", notes);
  }
}

/** Ask for a full date and time to set the calendar to. */
async function promptDate({ year, month, day, clock }) {
  const cal = calendar();
  const options = cal.months.map((m, i) => `<option value="${i}"${i === month ? " selected" : ""}>${foundry.utils.escapeHTML(m.name)}</option>`).join("");
  return foundry.applications.api.DialogV2.prompt({
    window: { title: L("WWN.Calendar.setDate"), icon: "fa-solid fa-calendar-check" },
    content: `<div class="wwn-auto wwn-dialog">
      <p class="hint">${L("WWN.Calendar.setDateHint")}</p>
      <label>${L("WWN.Time.unit.day")} <input type="number" name="day" value="${day}" min="1" step="1" required></label>
      <label>${L("WWN.Calendar.month")} <select name="month">${options}</select></label>
      <label>${L("WWN.Calendar.year")} <input type="number" name="year" value="${year}" step="1" required></label>
      <label>${L("WWN.Calendar.hour")} <input type="text" name="clock" value="${clock}" placeholder="14:30"></label>
    </div>`,
    rejectClose: false,
    ok: {
      label: L("WWN.Calendar.setDate"),
      callback: (event, button) => {
        const f = button.form.elements;
        const [h, m] = f.clock.value.split(":").map(n => parseInt(n, 10) || 0);
        return {
          year: Math.trunc(Number(f.year.value)) || cal.yearZero, month: Number(f.month.value), day: Math.trunc(Number(f.day.value)) || 1,
          hour: Math.min(Math.max(0, h), cal.hoursPerDay - 1), minute: Math.min(Math.max(0, m ?? 0), 59)
        };
      }
    }
  });
}

const lines = text => String(text ?? "").split("\n").map(l => l.trim()).filter(Boolean);

/** Months as text, one per line: "January, 31" or, with leap days, "February, 28/29". */
export const monthsToText = months => months.map(m => `${m.name}, ${m.days}${(m.leapDays ?? m.days) !== m.days ? `/${m.leapDays}` : ""}`).join("\n");

export function monthsFromText(text) {
  return lines(text).map(line => {
    const [, name, days, leapDays] = line.match(/^(.*?)[,\s]+(\d+)(?:\s*\/\s*(\d+))?$/) ?? [null, line, "0"];
    return { name: name.trim(), days: Number(days), leapDays: Number(leapDays ?? days) };
  });
}

/** Choose a calendar and climate, or write a custom calendar. */
export class CalendarSettings extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "wwn-calendar-settings",
    tag: "form",
    classes: ["wwn-auto", "wwn-app", "wwn-calendar-settings"],
    position: { width: 560, height: "auto" },
    window: { title: "WWN.Calendar.settings", icon: "fa-solid fa-calendar-plus", resizable: true, contentClasses: ["standard-form"] },
    form: { handler: CalendarSettings.#onSubmit, closeOnSubmit: false },
    actions: { copyPreset: CalendarSettings.#onCopyPreset }
  };

  static PARTS = { body: { template: `systems/${SYSTEM}/templates/time/calendar-settings.hbs`, scrollable: [".custom-calendar"] } };

  /** The choice and custom calendar being edited, until saved. */
  #draft = null;

  async _prepareContext() {
    this.#draft ??= {
      id: setting("calendarId"), climate: setting("climate"),
      custom: setting("customCalendar")?.months ? setting("customCalendar") : { ...CALENDARS.gregorian, name: L("WWN.Calendar.customName") }
    };
    const { id, climate, custom } = this.#draft;
    return {
      id, climate, custom, isCustom: id === "custom",
      calendars: { ...Object.fromEntries(Object.values(CALENDARS).map(c => [c.id, c.name])), custom: L("WWN.Calendar.custom") },
      presets: Object.fromEntries(Object.values(CALENDARS).map(c => [c.id, c.name])),
      climates: Object.fromEntries(CLIMATES.map(k => [k, `WWN.Climate.${k}`])),
      months: monthsToText(custom.months), weekdays: custom.weekdays.join("\n"),
      leapRules: Object.fromEntries(LEAP_RULES.map(k => [k, `WWN.Calendar.leap.${k}`])),
      seasons: SEASON_KINDS.map(kind => {
        const s = custom.seasons.find(x => x.kind === kind);
        return { kind, label: `WWN.Season.${kind}`, name: s?.name ?? "", month: (s?.month ?? 0) + 1, day: s?.day ?? 1 };
      })
    };
  }

  _onRender(context, options) {
    super._onRender(context, options);
    this.element.querySelector("[name=id]").addEventListener("change", () => { this.#read(); this.render(); });
  }

  #read() {
    const data = new foundry.applications.ux.FormDataExtended(this.element).object;
    this.#draft.id = data.id;
    this.#draft.climate = data.climate;
    if (data.months === undefined) return;
    this.#draft.custom = {
      id: "custom", name: data.name, yearZero: Number(data.yearZero), yearSuffix: data.yearSuffix ?? "",
      firstWeekday: 0, weekdays: lines(data.weekdays), months: monthsFromText(data.months),
      leap: { rule: data.leapRule, interval: Number(data.leapInterval), start: Number(data.leapStart) },
      hoursPerDay: Number(data.hoursPerDay),
      seasons: SEASON_KINDS.filter(k => data[`${k}Name`]?.trim()).map(kind => ({
        name: data[`${kind}Name`].trim(), kind, month: Number(data[`${kind}Month`]) - 1, day: Number(data[`${kind}Day`]) || 1
      }))
    };
  }

  static #onCopyPreset() {
    this.#read();
    const preset = CALENDARS[this.element.querySelector("[name=preset]").value];
    this.#draft.custom = { ...foundry.utils.deepClone(preset), id: "custom", name: this.#draft.custom.name };
    this.render();
  }

  static async #onSubmit() {
    this.#read();
    const { id, climate, custom } = this.#draft;
    if (id === "custom") {
      const problems = calendarProblems(custom);
      if (problems.length) {
        for (const p of problems) ui.notifications.error(L(p));
        return;
      }
      await saveSetting("customCalendar", custom);
    }
    await saveSetting("climate", climate);
    await saveSetting("calendarId", id);
    ui.notifications.info(F("WWN.Calendar.saved", { name: calendar().name }));
    this.close();
  }
}
