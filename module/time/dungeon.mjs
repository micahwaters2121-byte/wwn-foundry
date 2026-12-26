/** The dungeon turn tracker: turns, wandering encounter checks and light sources. */
import { ALERTNESS, checkDue, TURN, turnsToCheck } from "../rules/dungeon.mjs";
import { SYSTEM, advance, clockText, saveSetting, setting } from "./clock.mjs";
import { F, L } from "./chat.mjs";
import { activeParty, encounterCheck, tableChoices } from "./regions.mjs";
import { describeLights, dropLight, lightChoices, lightSource, toggleLight } from "./lights.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const DEFAULTS = { active: false, name: "", turn: 0, interval: 3, danger: 6, table: "", endScenes: true, log: [] };
const TASKS = ["move", "search", "lock", "fight", "aftermath", "parley", "device", "wait"];
const LOG_LENGTH = 60;

export const dungeon = () => ({ ...DEFAULTS, ...setting("dungeon") });
export const updateDungeon = change => saveSetting("dungeon", { ...dungeon(), ...change });
export const turnsUntilCheck = (d = dungeon()) => turnsToCheck(d.turn, Number(d.interval));

export const enterSite = () => updateDungeon({ active: true, turn: 0, log: [] });
export const leaveSite = () => updateDungeon({ active: false });

/** Characters the tracker shows: the party, or every player character without one. */
export function explorers() {
  const party = activeParty();
  if (party) return party.system.people.map(p => p.actor);
  return game.actors.filter(a => a.type === "character" && a.hasPlayerOwner);
}

let running = false;

/** Take turns until the count is done or an encounter comes up. */
export async function takeTurns(count = 1, task = "") {
  if (running || !game.user.isGM) return;
  running = true;
  try {
    for (let i = 0; i < count; i++) {
      const d = dungeon();
      const turn = d.turn + 1;
      const entry = { turn, time: clockText(), task };
      await updateDungeon({ turn, log: [entry, ...d.log].slice(0, LOG_LENGTH) });
      await advance(TURN, { reason: "dungeon" });
      if (d.endScenes) await endSceneFor(explorers());
      if (!checkDue(turn, Number(d.interval))) continue;
      const hit = await encounterCheck({
        die: d.danger, table: d.table, title: F("WWN.Dungeon.checkTitle", { turn }), actor: activeParty()
      });
      if (hit) break;
    }
  } finally {
    running = false;
  }
}

/** Undo the last turn: its time and its log line. Lit torches get the time back; ones that burned out stay out. */
export async function undoTurn() {
  const d = dungeon();
  if (running || !d.turn) return;
  await updateDungeon({ turn: d.turn - 1, log: d.log.slice(1) });
  await advance(-TURN, { reason: "dungeon" });
}

async function endSceneFor(actors) {
  for (const actor of actors) {
    if (actor.type !== "character") continue;
    const used = actor.system.effort.scene || actor.system.heroicDetermination
      || ["veteransLuck", "masterfulExpertise", "whirlwind", "legendaryExpertise"].some(k => actor.getFlag(SYSTEM, k));
    if (used) await actor.endScene({ silent: true });
  }
}

export class DungeonApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "wwn-dungeon",
    classes: ["wwn-auto", "wwn-app", "wwn-dungeon"],
    position: { width: 560, height: 640 },
    window: { title: "WWN.Dungeon.title", icon: "fa-solid fa-dungeon", resizable: true },
    actions: {
      enter: enterSite,
      leave: leaveSite,
      turn: DungeonApp.#onTurn,
      undo: undoTurn,
      light: DungeonApp.#onLight,
      toggleLight: DungeonApp.#onToggle,
      dropLight: DungeonApp.#onDrop,
      openActor: DungeonApp.#onOpenActor
    }
  };

  static PARTS = { body: { template: `systems/${SYSTEM}/templates/time/dungeon.hbs`, scrollable: [".time-scroll"] } };

  async _prepareContext() {
    const d = dungeon();
    const isGM = game.user.isGM;
    return {
      isGM, d,
      time: clockText(),
      untilCheck: isGM ? turnsUntilCheck(d) : null,
      intervals: Object.entries(ALERTNESS).map(([value, key]) => ({ value: Number(value), label: L(`WWN.Dungeon.alert.${key}`) }))
        .sort((a, b) => (a.value || 99) - (b.value || 99)).map(o => ({ ...o, selected: o.value === Number(d.interval) })),
      dice: [4, 6, 8, 10, 12].map(n => ({ value: n, label: `1d${n}`, selected: n === Number(d.danger) })),
      tables: tableChoices(d.table),
      tasks: Object.fromEntries(TASKS.map(t => [t, `WWN.Dungeon.task.${t}`])),
      task: this._task ?? "move",
      log: d.log.map(e => ({ ...e, task: e.task ? L(`WWN.Dungeon.task.${e.task}`) : "" })),
      people: explorers().map(actor => ({
        uuid: actor.uuid, name: actor.name, img: actor.img, canEdit: actor.isOwner,
        lights: describeLights(actor), choices: actor.isOwner ? lightChoices(actor) : []
      }))
    };
  }

  _onRender(context, options) {
    super._onRender(context, options);
    for (const field of this.element.querySelectorAll("[data-dungeon]")) {
      field.addEventListener("change", () => updateDungeon({
        [field.dataset.dungeon]: field.type === "checkbox" ? field.checked : (field.dataset.number ? Number(field.value) : field.value)
      }));
    }
    const task = this.element.querySelector("select[name=task]");
    task?.addEventListener("change", () => { this._task = task.value; });
  }

  static #onTurn(event, target) {
    return takeTurns(Number(target.dataset.count) || 1, this._task ?? "move");
  }

  static #actor(target) {
    return fromUuidSync(target.closest("[data-uuid]")?.dataset.uuid);
  }

  static #onLight(event, target) {
    const key = target.closest("[data-uuid]").querySelector("select").value;
    return lightSource(DungeonApp.#actor(target), key);
  }

  static #onToggle(event, target) {
    return toggleLight(DungeonApp.#actor(target), target.dataset.light);
  }

  static #onDrop(event, target) {
    return dropLight(DungeonApp.#actor(target), target.dataset.light);
  }

  static #onOpenActor(event, target) {
    return DungeonApp.#actor(target)?.sheet.render(true);
  }
}
