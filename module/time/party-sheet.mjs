/** The party sheet: members, shared supplies, overland travel and regions. */
import { WwnActorSheet } from "../sheets/base-actor-sheet.mjs";
import { CARRIERS, DANGERS, carryingCapacity, supplyLoad, TERRAINS, roundMiles } from "../rules/travel.mjs";
import { CLIMATES } from "../rules/weather.mjs";
import { SYSTEM, format, saveSetting, setting } from "./clock.mjs";
import { F, L } from "./chat.mjs";
import { activeParty, addRegion, deleteRegion, regionById, regions, tableChoices, updateRegion } from "./regions.mjs";
import { describeWeather, rerollWeather, weatherNow } from "./weather.mjs";
import { ACTIVITY_LABELS, FORAGE_LABELS, FOUL_LABELS, RESOURCE_LABELS, TERRAIN_LABELS } from "./party-data.mjs";
import { carriedSupplies, conditions, downtime, fillWaterskins, makeCamp, restForNight, needsOf, peopleCount, preserveForage, spendDay } from "./travel.mjs";
import { describeLights } from "./lights.mjs";

const T = `systems/${SYSTEM}/templates/time`;
const pct = (v, m) => Math.max(0, Math.min(100, Math.round((v / Math.max(1, m)) * 100)));

export class WwnPartySheet extends WwnActorSheet {
  static DEFAULT_OPTIONS = {
    classes: ["party", "wwn-rail"],
    position: { width: 784, height: 780 },
    actions: {
      openMember: WwnPartySheet.#onOpenMember,
      removeMember: WwnPartySheet.#onRemoveMember,
      addPlayers: WwnPartySheet.#onAddPlayers,
      makeActive: WwnPartySheet.#onMakeActive,
      spendDay: WwnPartySheet.#onSpendDay,
      makeCamp: WwnPartySheet.#onMakeCamp,
      restNight: WwnPartySheet.#onRestNight,
      downtime: WwnPartySheet.#onDowntime,
      resetJourney: WwnPartySheet.#onResetJourney,
      fillWaterskins: WwnPartySheet.#onFillWaterskins,
      preserveForage: WwnPartySheet.#onPreserve,
      addRegion: WwnPartySheet.#onAddRegion,
      deleteRegion: WwnPartySheet.#onDeleteRegion,
      goToRegion: WwnPartySheet.#onGoToRegion
    }
  };

  static PARTS = {
    header: { template: `${T}/party-header.hbs` },
    tabs: { template: "templates/generic/tab-navigation.hbs" },
    travel: { template: `${T}/party-travel.hbs`, scrollable: [""] },
    members: { template: `${T}/party-members.hbs`, scrollable: [""] },
    supplies: { template: `${T}/party-supplies.hbs`, scrollable: [""] },
    regions: { template: `${T}/party-regions.hbs`, scrollable: [""] },
    notes: { template: `${T}/party-notes.hbs`, scrollable: [""] }
  };

  static TABS = {
    primary: {
      tabs: [
        { id: "travel", icon: "fa-solid fa-route" },
        { id: "members", icon: "fa-solid fa-users" },
        { id: "supplies", icon: "fa-solid fa-wheat-awn" },
        { id: "regions", icon: "fa-solid fa-map" },
        { id: "notes", icon: "fa-solid fa-feather" }
      ],
      initial: "travel",
      labelPrefix: "WWN.Party.tab"
    }
  };

  #refresh = null;

  _configureRenderParts(options) {
    const parts = super._configureRenderParts(options);
    if (!game.user.isGM) delete parts.regions;
    return parts;
  }

  _prepareTabs(group) {
    const tabs = super._prepareTabs(group);
    if (group === "primary" && !game.user.isGM) delete tabs.regions;
    return tabs;
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const party = this.document;
    const s = party.system;
    const t = s.travel;
    const c = conditions(party);
    const needs = needsOf(party);
    const carried = carriedSupplies(party);
    const people = peopleCount(party);
    const fresh = s.supplies.fresh.reduce((n, f) => n + f.units, 0);
    const daysOf = (have, need) => (need ? Math.floor(have / need) : null);

    Object.assign(context, {
      isActive: activeParty() === party,
      date: format(),
      weather: describeWeather(weatherNow()),
      region: c.region,
      people,
      members: s.people.map(m => ({
        uuid: m.uuid, name: m.actor.name, img: m.actor.img,
        classes: m.actor.items.filter(i => i.type === "class").map(i => i.name).join(", "),
        hp: m.actor.system.hp, hpPct: pct(m.actor.system.hp?.value ?? 0, m.actor.system.hp?.max ?? 0),
        strain: m.actor.system.strain ?? null,
        move: m.actor.system.encumbrance?.move ?? null,
        lights: describeLights(m.actor).filter(l => l.lit),
        privation: [
          m.food ? F("WWN.Party.daysHungry", { days: m.food }) : "",
          m.water ? F("WWN.Party.daysThirsty", { days: m.water }) : ""
        ].filter(Boolean).join(", ")
      })),
      travel: {
        mph: roundMiles(c.mph), dayMiles: roundMiles(c.mph * t.hours), hoursLeft: roundMiles(c.hoursLeft),
        usedPct: pct(t.used, t.hours), foul: c.foul, free: c.free,
        journeyPct: t.distance ? pct(t.miles, t.distance) : 0,
        daysToGo: t.distance && c.mph ? Math.ceil((t.distance - t.miles) / (c.mph * t.hours)) : null,
        danger: c.danger ? `1d${c.danger}` : L("WWN.Travel.noChecks"),
        goLabel: `WWN.Travel.go.${t.activity}`,
        atSea: t.terrain === "sea",
        foraging: t.activity.startsWith("forage"),
        travelling: t.activity === "travel",
        scouting: t.activity === "scout",
        scoutHours: TERRAINS[t.terrain].scoutDays * t.hours
      },
      choices: {
        regions: Object.fromEntries([["", L("WWN.Region.none")], ...regions().map(r => [r.id, r.name])]),
        terrain: TERRAIN_LABELS, activity: ACTIVITY_LABELS, foul: FOUL_LABELS, forage: FORAGE_LABELS, resources: RESOURCE_LABELS,
        climate: Object.fromEntries(CLIMATES.map(k => [k, `WWN.Climate.${k}`])),
        danger: Object.entries(DANGERS).map(([value, k]) => ({ value: Number(value), label: L(`WWN.Danger.${k}`) }))
      },
      supplies: ["food", "water", "fuel", "fodder"].map(key => {
        const have = s.supplies[key] + (key === "food" ? fresh : 0);
        const inPacks = carried[key] ?? 0;
        const days = daysOf(have + inPacks, needs[key]);
        return {
          key, label: `WWN.Supply.${key}`, value: s.supplies[key], need: needs[key], packs: key in carried ? inPacks : null,
          days: days === null ? L("WWN.Supply.notNeeded") : F("WWN.Supply.days", { days }), low: days !== null && days < 2
        };
      }),
      fresh: s.supplies.fresh, freshUnits: fresh, waterskins: carried.waterskins,
      load: { value: supplyLoad(s.supplies), max: carryingCapacity(s.carriers) },
      carriers: Object.entries(CARRIERS).map(([key, info]) => ({ key, label: `WWN.Carrier.${key}`, load: info.load, value: s.carriers[key] })),
      enrichedNotes: await this._enrich(s.notes)
    });
    if (game.user.isGM) {
      context.regions = regions().map(r => ({ ...r, here: r.id === t.region, tables: tableChoices(r.dayTable, r.nightTable) }));
    }
    return context;
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    // Region rows live in a world setting, so they are saved by hand, not with the sheet's form.
    for (const field of this.element.querySelectorAll("[data-region-field]")) {
      field.addEventListener("change", event => {
        event.stopPropagation();
        const value = field.dataset.number ? Number(field.value) : field.value;
        updateRegion(field.closest("[data-region]").dataset.region, { [field.dataset.regionField]: value });
      });
    }
    this.element.querySelector("select.region-select")?.addEventListener("change", event => {
      event.stopPropagation();
      this.#moveTo(event.target.value);
    });
  }

  /** Members, weather and regions live outside this actor, so redraw when they change. */
  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    const redraw = foundry.utils.debounce(() => { if (this.rendered) this.render(); }, 100);
    const onActor = actor => { if (this.document.system.members.some(m => m.uuid === actor.uuid)) redraw(); };
    this.#refresh = [["wwn.timeRefresh", redraw], ["updateActor", onActor], ["deleteActor", onActor]]
      .map(([hook, fn]) => [hook, Hooks.on(hook, fn)]);
  }

  _onClose(options) {
    super._onClose(options);
    for (const [hook, id] of this.#refresh ?? []) Hooks.off(hook, id);
    this.#refresh = null;
  }

  async #moveTo(id) {
    const before = regionById(this.document.system.travel.region)?.climate ?? setting("climate");
    const region = regionById(id);
    await this.document.update({
      "system.travel.region": id, "system.travel.scouted": 0, "system.travel.streak": 0, "system.travel.foraged": false,
      ...(region ? { "system.travel.terrain": region.terrain } : {})
    });
    if (game.user.isGM && setting("rollWeather") && activeParty() === this.document && (region?.climate ?? setting("climate")) !== before) await rerollWeather();
  }

  async _onDropActor(event, actor) {
    if (!this.isEditable || actor.type === "party") return null;
    if (actor.pack || actor.isToken) {
      ui.notifications.warn(L("WWN.Party.worldOnly"));
      return null;
    }
    await addMembers(this.document, [actor]);
    return actor;
  }

  async _onDropDocument(event, document) {
    if (document.documentName !== "RollTable") return super._onDropDocument(event, document);
    const row = event.target.closest?.("[data-region]");
    if (!row || !game.user.isGM) return null;
    const field = event.target.closest("[data-region-field=nightTable]") ? "nightTable" : "dayTable";
    await updateRegion(row.dataset.region, { [field]: document.uuid });
    return document;
  }

  /** Buttons that run a whole day or night: ignore a second click while one is working. */
  async #run(task) {
    if (this._busy || !game.user.isGM) return;
    this._busy = true;
    try {
      await task();
    } finally {
      this._busy = false;
    }
  }

  static #onOpenMember(event, target) {
    return fromUuidSync(target.closest("[data-uuid]").dataset.uuid)?.sheet.render(true);
  }

  static #onRemoveMember(event, target) {
    const { uuid } = target.closest("[data-uuid]").dataset;
    return this.document.update({ "system.members": this.document.system.toObject().members.filter(m => m.uuid !== uuid) });
  }

  static #onAddPlayers() {
    return addMembers(this.document, playerCharacters());
  }

  static #onMakeActive() {
    return saveSetting("activeParty", this.document.uuid);
  }

  static #onSpendDay() {
    return this.#run(() => spendDay(this.document));
  }

  static #onMakeCamp() {
    return this.#run(() => makeCamp(this.document));
  }

  static #onRestNight() {
    return this.#run(() => restForNight(this.document));
  }

  static #onDowntime() {
    return promptDowntime(this.document);
  }

  static #onResetJourney() {
    return this.document.update({ "system.travel.miles": 0, "system.travel.distance": 0, "system.travel.destination": "" });
  }

  static #onFillWaterskins() {
    return fillWaterskins(this.document);
  }

  static #onPreserve() {
    return this.#run(() => preserveForage(this.document));
  }

  static #onAddRegion() {
    return addRegion();
  }

  static async #onDeleteRegion(event, target) {
    const { region: id } = target.closest("[data-region]").dataset;
    const { name } = regionById(id) ?? {};
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: F("WWN.Item.deleteTitle", { name }) },
      content: `<div class="wwn-auto wwn-dialog"><p>${F("WWN.Region.deleteConfirm", { name: foundry.utils.escapeHTML(name ?? "") })}</p></div>`
    });
    if (ok) await deleteRegion(id);
  }

  static #onGoToRegion(event, target) {
    return this.#moveTo(target.closest("[data-region]").dataset.region);
  }
}

const playerCharacters = () => game.actors.filter(a => a.type === "character" && a.hasPlayerOwner);

async function addMembers(party, actors) {
  const members = party.system.toObject().members;
  const known = new Set(members.map(m => m.uuid));
  const fresh = actors.filter(a => !known.has(a.uuid)).map(a => ({ uuid: a.uuid, food: 0, water: 0 }));
  if (fresh.length) await party.update({ "system.members": [...members, ...fresh] });
}

/** Open the party in use. A GM without one gets a new party holding every player's character. */
export async function openParty() {
  const party = activeParty();
  if (party) {
    if (party.testUserPermission(game.user, "OBSERVER")) return party.sheet.render(true);
    return ui.notifications.warn(L("WWN.Party.noPermission"));
  }
  if (!game.user.isGM) return ui.notifications.info(L("WWN.Party.noneYet"));
  const created = await Actor.create({
    name: L("WWN.Party.defaultName"), type: "party", img: "icons/svg/castle.svg",
    ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER },
    system: { members: playerCharacters().map(a => ({ uuid: a.uuid })) }
  });
  return created?.sheet.render(true);
}

/** Ask how many days pass, then pass them. */
export async function promptDowntime(party = activeParty()) {
  if (!game.user.isGM) return;
  const answer = await foundry.applications.api.DialogV2.prompt({
    window: { title: L("WWN.Downtime.title"), icon: "fa-solid fa-mug-hot" },
    content: `<div class="wwn-auto wwn-dialog">
      <p class="hint">${L("WWN.Downtime.hint")}</p>
      <label>${L("WWN.Downtime.days")} <input type="number" name="days" value="7" min="1" max="3650" step="1" autofocus></label>
      ${party ? `<label>${L("WWN.Downtime.rest")} <input type="checkbox" name="rest" checked></label>` : ""}
    </div>`,
    rejectClose: false,
    ok: {
      label: L("WWN.Downtime.pass"),
      callback: (event, button) => ({
        days: Math.floor(Number(button.form.elements.days.value)) || 0, rest: button.form.elements.rest?.checked ?? false
      })
    }
  });
  if (answer) await downtime(party, answer.days, { rest: answer.rest });
}
