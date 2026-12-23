/** The ship sheet: fighting the ship, her crew, hull, hold and voyage. */
import { WwnActorSheet } from "../sheets/base-actor-sheet.mjs";
import { gatherType } from "../gm/content.mjs";
import { PROPULSION_LABELS, RANGE_LABELS, SIZE_LABELS } from "../data/actor-ship.mjs";
import { CREW, OFFICES, SUPPLIES, crewPay, inRange, loadCost, oversized, partTons, personStrength } from "../rules/ships.mjs";
import { DIFFICULTIES } from "../rules/checks.mjs";
import { F, L, SYSTEM, bestLevel, bestPair, esc, foeOf, gunsOf, officer, partsOf, shipState } from "./common.mjs";
import { refitCost, repairsNeeded } from "./voyage.mjs";
import { command } from "./register.mjs";

const T = `systems/${SYSTEM}/templates/ship`;
const pct = (v, m) => Math.max(0, Math.min(100, Math.round((v / Math.max(1, m)) * 100)));
const silver = n => Math.round(n).toLocaleString(game.i18n.lang ?? "en");
const DEPARTMENTS = [...OFFICES, "general"];

const select = (name, entries, chosen) => `<select name="${name}">${Object.entries(entries).map(([v, label]) =>
  `<option value="${esc(v)}"${String(v) === String(chosen) ? " selected" : ""}>${esc(label)}</option>`).join("")}</select>`;
const field = (key, control) => `<label>${L(key)} ${control}</label>`;
const localized = labels => Object.fromEntries(Object.entries(labels).map(([k, v]) => [k, L(v)]));

/** Ask for a few choices. Resolves to the form's values, or null if closed. */
async function ask(title, body, { ok = "WWN.Ship.go", icon = "fa-solid fa-ship" } = {}) {
  return foundry.applications.api.DialogV2.prompt({
    window: { title, icon }, content: `<div class="wwn-auto wwn-dialog">${body}</div>`, rejectClose: false,
    ok: {
      label: L(ok),
      callback: (event, button) => Object.fromEntries([...button.form.elements].filter(e => e.name)
        .map(e => [e.name, e.type === "checkbox" ? e.checked : e.value]))
    }
  });
}

export class WwnShipSheet extends WwnActorSheet {
  static DEFAULT_OPTIONS = {
    classes: ["ship", "wwn-framed", "wwn-rail"],
    position: { width: 940, height: 820 },
    actions: {
      shipAct: WwnShipSheet.#onAct,
      startBattle: WwnShipSheet.#onStart,
      quickFight: WwnShipSheet.#onQuick,
      endTurn: WwnShipSheet.#onEndTurn,
      endBattle: WwnShipSheet.#onEndBattle,
      boardingFight: WwnShipSheet.#onBoarding,
      addCrisis: WwnShipSheet.#onAddCrisis,
      resolveCrisis: WwnShipSheet.#onResolveCrisis,
      openPerson: WwnShipSheet.#onOpenPerson,
      removePerson: WwnShipSheet.#onRemovePerson,
      addPlayers: WwnShipSheet.#onAddPlayers,
      togglePart: WwnShipSheet.#onTogglePart,
      addCargo: WwnShipSheet.#onAddCargo,
      removeCargo: WwnShipSheet.#onRemoveCargo,
      buySupply: WwnShipSheet.#onBuySupply,
      payCrew: WwnShipSheet.#onPayCrew,
      sailDay: WwnShipSheet.#onSailDay,
      portDays: WwnShipSheet.#onPort
    }
  };

  static PARTS = {
    sidebar: { template: `${T}/sidebar.hbs`, scrollable: [""] },
    header: { template: `${T}/header.hbs` },
    tabs: { template: "templates/generic/tab-navigation.hbs" },
    battle: { template: `${T}/battle.hbs`, scrollable: [""] },
    crew: { template: `${T}/crew.hbs`, scrollable: [""] },
    hull: { template: `${T}/hull.hbs`, scrollable: [""] },
    hold: { template: `${T}/hold.hbs`, scrollable: [""] },
    voyage: { template: `${T}/voyage.hbs`, scrollable: [""] },
    notes: { template: `${T}/notes.hbs`, scrollable: [""] }
  };

  static TABS = {
    primary: {
      tabs: [
        { id: "battle", icon: "fa-solid fa-burst" }, { id: "crew", icon: "fa-solid fa-users" }, { id: "hull", icon: "fa-solid fa-ship" },
        { id: "hold", icon: "fa-solid fa-boxes-stacked" }, { id: "voyage", icon: "fa-solid fa-compass" }, { id: "notes", icon: "fa-solid fa-feather" }
      ],
      initial: "battle", labelPrefix: "WWN.Ship.tab"
    }
  };

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const ship = this.document;
    const s = ship.system;
    const b = s.battle;
    const state = shipState(ship);
    const foe = foeOf(ship);
    this.actionList ??= await gatherType("shipAction", ["system.department", "system.cost", "system.order", "system.effect", "system.description"]);
    const expanded = Object.fromEntries([...(this._expanded ?? [])].map(id => [id, true]));
    const people = state.people;
    const parts = partsOf(ship);
    const tonsMax = s.fit.cargo;
    const months = state.months;

    Object.assign(context, {
      state, expanded, isActive: b.active,
      hpPct: pct(s.hp.value, s.hp.max), crewPct: pct(state.strength.value, state.strength.max),
      sizeLabel: `WWN.Ship.size.${s.hull.size}`,
      headTags: [
        state.hands.adrift && "WWN.Ship.tag.adrift", !state.hands.adrift && state.hands.speed < 1 && "WWN.Ship.tag.shorthanded",
        !s.supplies.stores && "WWN.Ship.tag.noStores", months > 0 && "WWN.Ship.tag.neglected"
      ].filter(Boolean),
      labels: { size: SIZE_LABELS, range: RANGE_LABELS, propulsion: PROPULSION_LABELS },
      battle: {
        ...b, rangeLabel: RANGE_LABELS[b.range], bolsterLabel: b.bolster.cp ? `WWN.Ship.office.${b.bolster.office}` : "",
        wrecked: b.marks.find(m => ["sunk", "hulk"].includes(m)) ?? "",
        crises: await Promise.all(b.crises.map(async c => ({ ...c, html: await this._enrich(c.text), open: expanded[c.id] }))),
        boosts: b.boosts.map(x => `WWN.Ship.boost.${x.split(":")[0]}`),
        canFight: b.boarding && !b.fought && b.acting
      },
      foe: foe ? {
        uuid: foe.uuid, name: foe.name, img: foe.img, acting: foe.system.battle.acting,
        ...(game.user.isGM ? { hp: foe.system.hp, strength: foe.system.strength, ac: foe.system.ac } : {})
      } : null,
      foes: Object.fromEntries([["", L("WWN.Ship.noFoe")], ...game.actors.filter(a => a.type === "ship" && a !== ship).map(a => [a.uuid, a.name])]),
      hasActions: this.actionList.length > 0,
      departments: DEPARTMENTS.map(id => ({
        id, label: `WWN.Ship.office.${id}`,
        officer: id === "general" ? L("WWN.Ship.anyone") : (officer(ship, id)?.name ?? F("WWN.Ship.crewOfficer", { bonus: s.skill })),
        actions: this.actionList.filter(a => a.system.department === id).sort((x, y) => x.system.order - y.system.order || x.name.localeCompare(y.name))
          .map(a => ({
            uuid: a.uuid, name: a.name, cost: a.system.cost, html: a.system.description, open: expanded[a.uuid],
            off: !b.acting || a.system.cost > b.cp + (b.bolster.office === id ? b.bolster.cp : 0)
          }))
      })).filter(d => d.actions.length),
      people: people.map(a => ({
        uuid: a.uuid, name: a.name, img: a.img, hp: a.system.hp,
        strength: personStrength({ type: a.type, level: a.system.level, hd: a.system.hd, warrior: a.items.some(i => i.type === "class" && i.system.archetype === "warrior") }),
        sail: bestPair(a, ["int", "dex"], ["Sail"]).bonus
      })),
      officers: OFFICES.map(id => ({
        id, label: `WWN.Ship.office.${id}`, value: s.officers[id],
        choices: Object.fromEntries([["", F("WWN.Ship.crewOfficer", { bonus: s.skill })], ...people.map(a => [a.uuid, a.name])])
      })),
      crewRows: Object.entries(CREW).map(([key, c]) => ({
        key, label: `WWN.Ship.crew.${key}`, value: s.crew[key], strength: Math.ceil(s.crew[key] * c.strength), pay: silver(s.crew[key] * c.pay)
      })),
      pay: silver(crewPay(s.crew)), funds: silver(s.funds),
      guns: parts.filter(p => p.system.kind !== "fitting").map(p => ({
        id: p.id, name: p.name, img: p.img, disabled: p.system.disabled, crew: p.system.crew, tons: partTons(p.system, s.hull),
        hit: p.system.kind === "ram" ? null : p.system.hitBonus ?? s.hitBonus,
        range: RANGE_LABELS[p.system.range], damage: p.system.damage + (p.system.harm === "crew" ? ` ${L("WWN.Ship.harm.crewShort")}` : ""),
        description: p.system.description, open: expanded[p.id]
      })),
      fittings: parts.filter(p => p.system.kind === "fitting").map(p => ({
        id: p.id, name: p.name, img: p.img, disabled: p.system.disabled, tons: partTons(p.system, s.hull), description: p.system.description, open: expanded[p.id]
      })),
      warnings: [
        s.fit.weaponTons > s.hull.weapons && F("WWN.Ship.warn.weaponTons", { tons: s.fit.weaponTons, max: s.hull.weapons }),
        state.tons > tonsMax && F("WWN.Ship.warn.overloaded", { tons: state.tons, max: tonsMax }),
        s.fit.partTons > s.fit.fittingSpace && L("WWN.Ship.warn.fittingSpace"),
        oversized(s.hull.size, s.fit.mounts, parts.map(p => p.system)) > 0 && L("WWN.Ship.warn.oversized"),
        s.fit.gunCrew > state.heads.able && F("WWN.Ship.warn.gunCrew", { need: s.fit.gunCrew, have: state.heads.able })
      ].filter(Boolean),
      value: silver(s.fit.value),
      hold: {
        tons: state.tons, max: tonsMax, pct: pct(state.tons, tonsMax), over: state.tons > tonsMax,
        supplies: Object.entries(SUPPLIES).map(([key, x]) => {
          const perDay = { food: state.heads.all, water: state.heads.all, stores: 1 }[key] ?? 0;
          const days = perDay ? Math.floor(s.supplies[key] / perDay) : null;
          const cost = loadCost(key, s.hull.size);
          return {
            key, label: `WWN.Ship.supply.${key}`, value: s.supplies[key], days, low: days !== null && days < 3,
            tons: Math.ceil(s.supplies[key] / x.load) * (x.tons[s.hull.size] ?? x.tons),
            buy: F(cost ? "WWN.Ship.buyLoad" : "WWN.Ship.takeLoad", { load: x.load, cost: silver(cost) })
          };
        })
      },
      voyage: {
        ...s.voyage, pct: s.voyage.distance ? pct(s.voyage.miles, s.voyage.distance) : 0, oars: s.hull.propulsion === "both",
        daysToGo: s.voyage.distance && state.miles ? Math.ceil((s.voyage.distance - s.voyage.miles) / state.miles) : null,
        months, refit: silver(refitCost(ship))
      },
      enrichedNotes: await this._enrich(s.notes)
    });
    return context;
  }

  /** Orders stay usable for a player who crews the ship but doesn't own her. */
  async _onRender(context, options) {
    await super._onRender(context, options);
    for (const button of this.element.querySelectorAll("button.order")) button.disabled = button.dataset.off === "true";
    // These two only set up a fight, so they aren't saved with the sheet.
    for (const choice of this.element.querySelectorAll("select.start-foe, select.start-range")) choice.addEventListener("change", event => event.stopPropagation());
  }

  /** Rows of the hold arrive as an object keyed by index. */
  _processFormData(event, form, formData) {
    const data = super._processFormData(event, form, formData);
    const rows = data.system?.hold;
    if (rows && !Array.isArray(rows)) data.system.hold = Object.keys(rows).sort((a, b) => a - b).map(k => rows[k]);
    return data;
  }

  async _onDropActor(event, actor) {
    if (!this.isEditable || ["party", "faction"].includes(actor.type)) return null;
    if (actor.pack || actor.isToken) {
      ui.notifications.warn(L("WWN.Party.worldOnly"));
      return null;
    }
    if (actor.type === "ship") {
      if (actor !== this.document && game.user.isGM) await this.#begin(actor.uuid);
      return actor;
    }
    await this.#enlist([actor]);
    return actor;
  }

  async _onDropItem(event, item) {
    if (!this.isEditable) return null;
    if (item.type === "shipPart") return super._onDropItem(event, item);
    if (item.system.isPhysical) {
      const hold = this.document.system.toObject().hold;
      await this.document.update({ "system.hold": [...hold, { name: item.name, tons: 1, worth: (item.system.cost ?? 0) * (item.system.quantity ?? 1) }] });
      return item;
    }
    ui.notifications.warn(L("WWN.Ship.warn.notAPart"));
    return null;
  }

  async #enlist(actors) {
    const roster = this.document.system.toObject().roster;
    const known = new Set(roster.map(r => r.uuid));
    const fresh = actors.filter(a => !known.has(a.uuid)).map(a => ({ uuid: a.uuid }));
    if (fresh.length) await this.document.update({ "system.roster": [...roster, ...fresh] });
  }

  async #order(kind, data) {
    if (this._busy) return null;
    this._busy = true;
    try {
      return await command(this.document, kind, data);
    } finally {
      this._busy = false;
    }
  }

  /* ---------- Fighting ---------- */

  /** Who may take this action, as {id: name}: people you play, and for the ship's owner the nameless officers. */
  #speakers(department) {
    const ship = this.document;
    const { acted } = ship.system.battle;
    const free = id => !acted.some(a => a.who === id && (a.general || department === "general"));
    const owns = a => a.testUserPermission(game.user, "OWNER");
    const crewed = OFFICES.filter(o => !officer(ship, o));
    if (department !== "general") {
      const actor = officer(ship, department);
      if (actor) return owns(actor) ? { [actor.uuid]: actor.name } : {};
      return ship.isOwner ? { [`office:${department}`]: L(`WWN.Ship.office.${department}`) } : {};
    }
    const people = ship.system.people.filter(owns).map(a => [a.uuid, a.name]);
    const offices = ship.isOwner ? crewed.map(o => [`office:${o}`, L(`WWN.Ship.office.${o}`)]) : [];
    return Object.fromEntries([...people, ...offices].filter(([id]) => free(id)));
  }

  static async #onAct(event, target) {
    const action = this.actionList.find(a => a.uuid === target.dataset.uuid);
    if (!action) return;
    const { department, effect } = action.system;
    const speakers = this.#speakers(department);
    const ids = Object.keys(speakers);
    if (!ids.length) {
      const holder = department === "general" ? null : officer(this.document, department);
      return ui.notifications.warn(holder ? F("WWN.Ship.warn.theirJob", { name: holder.name }) : L("WWN.Ship.warn.nobodyFree"));
    }
    const form = this.#choices(effect);
    if (form?.error) return ui.notifications.warn(form.error);
    let answer = {};
    if (form || ids.length > 1) {
      answer = await ask(action.name, (ids.length > 1 ? field("WWN.Ship.who", select("who", speakers, ids[0])) : "") + (form?.body ?? ""));
      if (!answer) return;
    }
    const { who = ids[0], ...raw } = answer;
    return this.#order("act", { action: action.uuid, who, opts: form?.read ? form.read(raw) : raw });
  }

  /** The extra choices an action needs. */
  #choices(effect) {
    const ship = this.document;
    const { battle } = ship.system;
    const skills = Object.fromEntries(CONFIG.WWN.skills.map(k => [k, k]));
    const pair = field("WWN.Check.attribute", select("attribute", localized(CONFIG.WWN.attributes), "int")) + field("WWN.Ship.skill", select("skill", skills, "Sail"));
    if (effect === "bolster") return { body: field("WWN.Ship.officer", select("office", Object.fromEntries(OFFICES.filter(o => o !== "captain").map(o => [o, L(`WWN.Ship.office.${o}`)])), "helmsman")) };
    if (effect === "setCourse") return { body: field("WWN.Ship.direction", select("direction", { closer: L("WWN.Ship.closer"), farther: L("WWN.Ship.farther") }, "closer")) };
    if (effect === "ram") return { body: field("WWN.Ship.alsoGrapple", '<input type="checkbox" name="grapple">') };
    if (effect === "beyond") return { body: pair };
    if (effect === "cutGrapples") return game.user.isGM && !battle.won ? { body: `<p class="hint">${L("WWN.Ship.cutAnyway")}</p>`, read: () => ({ allow: true }) } : null;
    if (effect === "crisis") {
      if (!battle.crises.length) return { error: L("WWN.Ship.warn.noCrisis") };
      return {
        body: field("WWN.Ship.crisis", select("crisis", Object.fromEntries(battle.crises.map(c => [c.id, c.name])))) + pair
          + field("WWN.Check.difficultyLabel", select("difficulty", Object.fromEntries(DIFFICULTIES.map(d => [d, L(`WWN.Check.d${d}`)])), 8)),
        read: raw => ({ ...raw, difficulty: Number(raw.difficulty) })
      };
    }
    if (effect === "emergencyRepair") {
      const broken = Object.fromEntries(partsOf(ship).filter(p => p.system.disabled && p.system.kind !== "fitting").map(p => [p.id, p.name]));
      if (battle.sails) broken.sails = L("WWN.Ship.rigging");
      return Object.keys(broken).length ? { body: field("WWN.Ship.mend", select("item", broken)) } : { error: L("WWN.Ship.warn.nothingBroken") };
    }
    if (["fireAll", "fireReady"].includes(effect)) return this.#gunChoices(effect);
    return null;
  }

  /** Every weapon in range, what it fires, and who aims it. */
  #gunChoices(effect) {
    const ship = this.document;
    const { range } = ship.system.battle;
    const guns = gunsOf(ship).filter(g => !g.system.disabled && (inRange(g.system.range, range) || (g.system.alt.damage && inRange(g.system.alt.range, range))));
    if (!guns.length) return { error: L("WWN.Ship.warn.noGuns") };
    const gunner = officer(ship, "gunner");
    const best = gunner ? Math.max(...["Shoot", "Lead"].map(k => bestPair(gunner, ["int"], [k]).level)) : ship.system.skill;
    const count = effect === "fireAll" ? guns.length : Math.max(1, best);
    const aimers = Object.fromEntries([["", L("WWN.Ship.gunCrew")], ...ship.system.people.map(a => [a.uuid, a.name])]);
    const rows = guns.map((g, i) => {
      const loads = {};
      if (inRange(g.system.range, range)) loads.main = `${g.system.damage} ${L(`WWN.Ship.harm.${g.system.harm}`)}`;
      if (g.system.alt.damage && inRange(g.system.alt.range, range)) loads.alt = `${g.system.alt.name || L("WWN.Ship.altShot")}: ${g.system.alt.damage} ${L(`WWN.Ship.harm.${g.system.alt.harm}`)}`;
      return `<div class="gun-row"><label class="check"><input type="checkbox" name="fire-${g.id}"${i < count ? " checked" : ""}> ${esc(g.name)}</label>
        ${select(`load-${g.id}`, loads)}${select(`aim-${g.id}`, aimers, "")}</div>`;
    });
    return {
      body: `<p class="hint">${effect === "fireAll" ? L("WWN.Ship.fireHint") : F("WWN.Ship.readyHint", { count })}</p>${rows.join("")}`,
      read: raw => ({ shots: guns.filter(g => raw[`fire-${g.id}`]).map(g => ({ id: g.id, alt: raw[`load-${g.id}`] === "alt", gunner: raw[`aim-${g.id}`] })) })
    };
  }

  #begin(foe) {
    const range = this.element?.querySelector("select.start-range")?.value ?? "sighted";
    return this.#order("start", { foe, range });
  }

  static #onStart() {
    return this.#begin(this.element.querySelector("select.start-foe")?.value ?? "");
  }

  static async #onQuick() {
    const answer = await ask(L("WWN.Ship.quick.title"),
      field("WWN.Ship.quick.odds", select("odds", { 2: L("WWN.Ship.quick.far"), 1: L("WWN.Ship.quick.better"), 0: L("WWN.Ship.quick.even"), "-1": L("WWN.Ship.quick.worse"), "-2": L("WWN.Ship.quick.hopeless") }, 0))
      + field("WWN.Ship.quick.intact", '<input type="checkbox" name="intact">') + field("WWN.Ship.quick.fleeing", '<input type="checkbox" name="fleeing">'));
    if (answer) await this.#order("quick", { ...answer, odds: Number(answer.odds) });
  }

  /** How many enemies the heroes keep busy, before a boarding fight. */
  async #askDistracted() {
    return ask(L("WWN.Ship.boardingFight"), `<p class="hint">${L("WWN.Ship.distractedHint")}</p>`
      + field("WWN.Ship.distracted", '<input type="number" name="distracted" value="0" min="0" step="1">'));
  }

  static async #onBoarding() {
    const answer = await this.#askDistracted();
    if (answer) await this.#order("boarding", { distracted: Math.max(0, Number(answer.distracted) || 0) });
  }

  static async #onEndTurn() {
    const { battle } = this.document.system;
    let distracted = 0;
    if (battle.boarding && !battle.fought) {
      const answer = await this.#askDistracted();
      if (!answer) return;
      distracted = Math.max(0, Number(answer.distracted) || 0);
    }
    return this.#order("endTurn", { distracted });
  }

  static async #onEndBattle() {
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: L("WWN.Ship.endBattle") }, content: `<div class="wwn-auto wwn-dialog"><p>${L("WWN.Ship.endBattleHint")}</p></div>`
    });
    if (ok) await this.#order("end");
  }

  static async #onAddCrisis() {
    const keys = ["cargo", "crew", "panic", "omen", "fire", "hull", "rigging", "trapped", "vip", "misfire"];
    const answer = await ask(L("WWN.Ship.addCrisis"), field("WWN.Ship.crisis",
      select("key", Object.fromEntries([["", L("WWN.Ship.rollCrisis")], ...keys.map(k => [k, L(`WWN.Ship.crisisKind.${k}`)])]), "")));
    if (answer) await this.#order("addCrisis", { key: answer.key });
  }

  static #onResolveCrisis(event, target) {
    return this.#order("resolveCrisis", { id: target.closest("[data-item-id]").dataset.itemId });
  }

  /* ---------- Crew, gear and hold ---------- */

  static #onOpenPerson(event, target) {
    return fromUuidSync(target.closest("[data-uuid]").dataset.uuid)?.sheet.render(true);
  }

  static #onRemovePerson(event, target) {
    const { uuid } = target.closest("[data-uuid]").dataset;
    const s = this.document.system.toObject();
    const officers = Object.fromEntries(Object.entries(s.officers).map(([k, v]) => [k, v === uuid ? "" : v]));
    return this.document.update({ "system.roster": s.roster.filter(r => r.uuid !== uuid), "system.officers": officers });
  }

  static #onAddPlayers() {
    return this.#enlist(game.actors.filter(a => a.type === "character" && a.hasPlayerOwner));
  }

  static #onTogglePart(event, target) {
    const part = this._itemFromEvent(target);
    return part?.update({ "system.disabled": !part.system.disabled });
  }

  static #onAddCargo() {
    return this.document.update({ "system.hold": [...this.document.system.toObject().hold, { name: L("WWN.Ship.newCargo"), tons: 1, worth: 0 }] });
  }

  static #onRemoveCargo(event, target) {
    const index = Number(target.closest("[data-index]").dataset.index);
    return this.document.update({ "system.hold": this.document.system.toObject().hold.filter((_, i) => i !== index) });
  }

  static #onBuySupply(event, target) {
    return this.#order("buy", { key: target.dataset.key });
  }

  static async #onPayCrew() {
    const month = crewPay(this.document.system.crew);
    const answer = await ask(L("WWN.Ship.payCrew"), field("WWN.Ship.payHow", select("half", {
      full: F("WWN.Ship.payMonth", { cost: silver(month) }), half: F("WWN.Ship.payAdvance", { cost: silver(Math.ceil(month / 2)) })
    }, "full")));
    if (answer) await this.#order("pay", { half: answer.half === "half" });
  }

  static #onSailDay() {
    return this.#order("sail");
  }

  static async #onPort() {
    const ship = this.document;
    const needs = repairsNeeded(ship);
    const points = needs.hull + needs.broken.reduce((n, x) => n + x.points, 0);
    const answer = await ask(L("WWN.Ship.inPort"),
      field("WWN.Ship.job.label", select("job", {
        rest: L("WWN.Ship.job.rest"),
        repair: F("WWN.Ship.job.repair", { points, rate: Math.max(0, bestLevel(ship, "Craft")) + Math.max(0, bestLevel(ship, "Sail")) }),
        careen: L("WWN.Ship.job.careen"), refit: F("WWN.Ship.job.refit", { cost: silver(refitCost(ship)) })
      }, points ? "repair" : "rest"))
      + field("WWN.Ship.job.days", '<input type="number" name="days" value="7" min="1" max="365" step="1">')
      + field("WWN.Ship.job.fresh", '<input type="checkbox" name="fresh" checked>')
      + field("WWN.Ship.job.buy", '<input type="checkbox" name="buy" checked>')
      + field("WWN.Ship.job.gearFirst", '<input type="checkbox" name="gearFirst">'), { icon: "fa-solid fa-anchor" });
    if (answer) await this.#order("port", { ...answer, days: Math.floor(Number(answer.days)) || 0 });
  }
}
