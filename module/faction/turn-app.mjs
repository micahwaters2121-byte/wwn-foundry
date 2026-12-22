/**
 * The guided faction turn: roll initiative, then walk each faction through
 * income, asset abilities, its one action and its goal. The turn is kept in a
 * world setting, so closing the window loses nothing.
 */
import {
  assetPurchase, attributeCost, expansionSites, factionRepair, factionUpkeep, payUpkeep, repairStep, saleValue,
  samePlace, turnOrder, FACTION_STATS
} from "../rules/factions.mjs";
import { ensureFolder, escapeHtml, gatherType } from "../gm/content.mjs";
import {
  abandonGoal, adoptGoal, assetsOf, attackAsset, buyAsset, completeGoal, countGoal, expandInfluence,
  factionView, hideAsset, postFactionCard, repairAsset, repairFaction, rivalBaseAt, sellAsset
} from "./ops.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const SYSTEM = "wwn-auto";
const STEPS = ["upkeep", "abilities", "action", "goal"];
const ACTIONS = ["attack", "move", "repair", "expand", "create", "hide", "sell", "none"];
const ASSET_FIELDS = ["category", "rating", "cost", "hp", "magic", "attack", "counter", "subtle", "startsStealthed", "upkeep", "income", "action"]
  .map(f => `system.${f}`);

const L = (key, data) => (data ? game.i18n.format(`WWN.Faction.${key}`, data) : game.i18n.localize(`WWN.Faction.${key}`));

/** What a faction has done so far this turn. */
const freshProgress = () => ({
  collected: false, action: null, freeExpand: false, attacked: [], used: [], repairs: {},
  factionRepaired: false, created: false, didAttack: false, rerolled: false, contests: []
});

export function registerFactionTurnSetting() {
  game.settings.register(SYSTEM, "factionTurn", {
    scope: "world", config: false, type: Object, default: { number: 0, active: false }
  });
}

export const factionTurnState = () => foundry.utils.deepClone(game.settings.get(SYSTEM, "factionTurn"));

export class FactionTurnApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "wwn-faction-turn",
    classes: ["wwn-auto", "wwn-builder", "wwn-gm", "faction-turn"],
    position: { width: 860, height: 720 },
    window: { title: "WWN.Faction.turn.title", icon: "fa-solid fa-chess-rook", resizable: true },
    actions: {
      startTurn: FactionTurnApp.#onStart,
      cancelTurn: FactionTurnApp.#onCancel,
      moveUp: FactionTurnApp.#onMoveUp,
      goStep: FactionTurnApp.#onGoStep,
      nextStep: FactionTurnApp.#onNext,
      collect: FactionTurnApp.#onCollect,
      loseAsset: FactionTurnApp.#onLoseAsset,
      useAbility: FactionTurnApp.#onUseAbility,
      toggleStealth: FactionTurnApp.#onToggleStealth,
      treasure: FactionTurnApp.#onTreasure,
      pickAction: FactionTurnApp.#onPickAction,
      attack: FactionTurnApp.#onAttack,
      contestAttack: FactionTurnApp.#onContestAttack,
      contestPass: FactionTurnApp.#onContestPass,
      repair: FactionTurnApp.#onRepair,
      repairFaction: FactionTurnApp.#onRepairFaction,
      expand: FactionTurnApp.#onExpand,
      buy: FactionTurnApp.#onBuy,
      hide: FactionTurnApp.#onHide,
      sell: FactionTurnApp.#onSell,
      goalDone: FactionTurnApp.#onGoalDone,
      goalDrop: FactionTurnApp.#onGoalDrop,
      goalAdopt: FactionTurnApp.#onGoalAdopt,
      raise: FactionTurnApp.#onRaise,
      openSheet: FactionTurnApp.#onOpenSheet
    }
  };

  static PARTS = {
    body: { template: "systems/wwn-auto/templates/faction/turn.hbs", scrollable: [".builder-step", ".turn-order"] }
  };

  /** Unsaved choices on the page, such as the selected attacker. */
  picks = {};

  get factions() {
    return game.actors.filter(a => a.type === "faction");
  }

  get faction() {
    return game.actors.get(this._turn?.order?.[this._turn.index]?.id) ?? null;
  }

  async save(changes = {}) {
    Object.assign(this._turn, changes);
    await game.settings.set(SYSTEM, "factionTurn", this._turn);
    this.render();
  }

  log(lines) {
    const name = this.faction?.name ?? "";
    for (const text of [lines].flat().filter(Boolean)) this._turn.log.push({ faction: name, text });
  }

  async _prepareContext() {
    this._turn ??= factionTurnState();
    const turn = this._turn;
    if (!turn.active) {
      return {
        setup: true, number: turn.number + 1,
        factions: this.factions.map(f => ({ id: f.id, name: f.name, img: f.img, alive: f.system.hp.value > 0 }))
      };
    }
    const faction = this.faction;
    const base = {
      number: turn.number,
      order: turn.order.map((o, i) => ({
        ...o, name: game.actors.get(o.id)?.name ?? L("turn.gone"), img: game.actors.get(o.id)?.img,
        current: i === turn.index, done: i < turn.index, canRise: i > turn.index + 1
      })),
      log: turn.log.filter(l => l.faction === faction?.name).slice(-8).reverse()
    };
    if (!faction) return { ...base, missing: true };
    const progress = turn.progress;
    return {
      ...base, faction, sys: faction.system, progress, step: turn.step,
      steps: STEPS.map((id, i) => ({
        id, label: `WWN.Faction.step.${id}`, active: id === turn.step, done: i < STEPS.indexOf(turn.step),
        skipped: faction.system.paralysed && ["abilities", "action"].includes(id)
      })),
      last: turn.index === turn.order.length - 1,
      paralysed: faction.system.paralysed,
      contest: this._contestContext(faction, progress),
      [turn.step]: await this[`_${turn.step}Context`](faction, progress)
    };
  }

  _upkeepContext(faction, progress) {
    const s = faction.system;
    const due = factionUpkeep(s, assetsOf(faction).map(a => a.system));
    const after = payUpkeep(s.treasure + (progress.collected ? 0 : s.income), due);
    return {
      income: s.income, due, after: after.treasure, unpaid: after.unpaidUpkeep,
      upkeepAssets: assetsOf(faction).filter(a => a.system.upkeep > 0).map(a => ({ name: a.name, upkeep: a.system.upkeep })),
      // Shown once collected: assets over the limit that couldn't be paid for.
      mustLose: progress.mustLose ?? 0,
      losable: (progress.mustLose ?? 0) > 0
        ? assetsOf(faction).filter(a => FACTION_STATS.includes(a.system.category) && s.assetCounts[a.system.category] > s[a.system.category])
          .map(a => ({ id: a.id, name: a.name, category: `WWN.Faction.category.${a.system.category}` }))
        : []
    };
  }

  async _abilitiesContext(faction, progress) {
    const enrich = foundry.applications.ux.TextEditor.implementation;
    const assets = [];
    for (const a of assetsOf(faction).filter(i => i.system.action)) {
      assets.push({
        id: a.id, name: a.name, img: a.img, location: a.system.location, stealth: a.system.stealth, cost: a.system.actionCost,
        used: progress.used.includes(a.id), disabled: a.system.disabled,
        description: await enrich.enrichHTML(a.system.description, { relativeTo: a })
      });
    }
    return { assets, places: this._places(), canExpand: faction.system.traits.includes("freeExpand") && !progress.freeExpand, ...this._expandContext(faction) };
  }

  _places() {
    return [...new Set(this.factions.flatMap(f => assetsOf(f).map(a => a.system.location)).filter(Boolean))].sort();
  }

  _expandContext(faction) {
    return { sites: expansionSites(assetsOf(faction).map(a => a.system)), maxBase: faction.system.treasure };
  }

  async _actionContext(faction, progress) {
    const chosen = progress.action;
    const context = {
      choices: ACTIONS.map(id => ({
        id, label: `WWN.Faction.action.${id}`, hint: `WWN.Faction.actionHint.${id}`, selected: id === chosen,
        // Once an action has been carried out, the turn's action is spent.
        locked: this._actionTaken(progress) && id !== chosen
      })),
      chosen, [`is_${chosen}`]: true
    };
    const assets = assetsOf(faction);
    const view = factionView(faction);
    if (chosen === "attack") Object.assign(context, this._attackContext(faction, progress));
    if (chosen === "move") {
      context.places = this._places();
      context.assets = assets.filter(a => a.system.category !== "base")
        .map(a => ({ id: a.id, name: a.name, location: a.system.location, subtle: a.system.subtle || a.system.stealth }));
    }
    if (chosen === "repair") {
      context.assets = assets.filter(a => a.system.hp.value < a.system.hp.max).map(a => ({
        id: a.id, name: a.name, hp: a.system.hp, ...repairStep(view, a.system, progress.repairs[a.id] ?? 0)
      })).map(a => ({ ...a, can: a.cost <= view.treasure }));
      context.self = {
        heals: factionRepair(view), done: progress.factionRepaired,
        can: view.treasure >= 1 && !progress.factionRepaired && faction.system.hp.value < faction.system.hp.max
      };
    }
    if (chosen === "expand") Object.assign(context, this._expandContext(faction), { expanded: progress.expanded });
    if (chosen === "create") {
      this._catalogue ??= await gatherType("asset", ASSET_FIELDS);
      context.bases = [...new Set(assets.filter(a => a.system.category === "base").map(a => a.system.location))];
      context.created = progress.created;
      const query = (this.picks.assetSearch ?? "").toLowerCase();
      context.assetSearch = this.picks.assetSearch ?? "";
      context.catalogue = this._catalogue.filter(a => a.system.category !== "base" && a.name.toLowerCase().includes(query)).map(a => {
        const offer = assetPurchase(a.system, view);
        return {
          uuid: a.uuid, name: a.name, ...offer, magic: `WWN.Faction.magicRating.${a.system.magic}`, needsMagic: a.system.magic !== "none",
          rating: a.system.rating, category: `WWN.Faction.category.${a.system.category}`, hp: a.system.hp?.max,
          reasonLabel: offer.reason ? `WWN.Faction.cannot.${offer.reason}` : ""
        };
      }).sort((a, b) => (b.ok - a.ok) || a.category.localeCompare(b.category) || (a.rating - b.rating));
      context.hasCatalogue = this._catalogue.length > 0;
    }
    if (chosen === "hide") {
      context.canHide = faction.system.cunning >= 3;
      context.assets = assets.filter(a => !a.system.stealth && a.system.category !== "base")
        .map(a => ({ id: a.id, name: a.name, location: a.system.location, blocked: rivalBaseAt(faction, a.system.location, this.factions) }))
        .map(a => ({ ...a, can: !a.blocked && view.treasure >= 2 }));
    }
    if (chosen === "sell") {
      context.assets = assets.filter(a => a.system.category !== "base").map(a => ({
        id: a.id, name: a.name, value: saleValue({ cost: a.system.cost, hp: a.system.hp.value, maxHp: a.system.hp.max })
      }));
    }
    return context;
  }

  _actionTaken(progress) {
    return progress.didAttack || progress.expanded || progress.created || progress.factionRepaired
      || progress.acted || Object.keys(progress.repairs).length > 0;
  }

  /** Attackers that haven't gone yet, and what each could strike. */
  _attackContext(faction, progress) {
    const ready = assetsOf(faction).filter(a => a.system.attack.stat && !a.system.disabled && !progress.attacked.includes(a.id));
    const attacker = ready.find(a => a.id === this.picks.attacker) ?? ready[0] ?? null;
    return {
      attackers: ready.map(a => ({ id: a.id, name: a.name, location: a.system.location, selected: a === attacker })),
      ...this._targetContext(attacker, this.factions.filter(f => f.id !== faction.id)),
      canReroll: faction.system.traits.includes("rerollAttack") && !progress.rerolled
    };
  }

  _targetContext(attacker, rivals) {
    if (!attacker) return { targets: [] };
    const a = attacker.system.attack;
    const targets = rivals.map(f => ({
      name: f.name,
      assets: assetsOf(f).filter(t => !t.system.stealth
        && (!attacker.system.location || !t.system.location || samePlace(t.system.location, attacker.system.location)))
        .map(t => ({ uuid: t.uuid, name: t.name, hp: t.system.hp.value, counter: t.system.counter, selected: t.uuid === this.picks.target }))
    })).filter(f => f.assets.length);
    return {
      targets,
      attackLine: L("attackLine", {
        stat: L(`stat.${a.stat}`), against: a.against ? L(`stat.${a.against}`) : "?", damage: a.damage || L("special")
      })
    };
  }

  /** The first rival entitled to strike the new base, if any. */
  _contestContext(faction, progress) {
    const contest = progress.contests[0];
    const rival = contest && game.actors.get(contest.factionId);
    const base = contest && faction.items.get(contest.baseId);
    if (!rival || !base) return null;
    const ready = assetsOf(rival).filter(a => a.system.attack.stat && !a.system.disabled
      && samePlace(a.system.location, base.system.location) && !contest.attacked.includes(a.id));
    const attacker = ready.find(a => a.id === this.picks.attacker) ?? ready[0] ?? null;
    return {
      rival: rival.name, location: base.system.location,
      attackers: ready.map(a => ({ id: a.id, name: a.name, selected: a === attacker })),
      ...this._targetContext(attacker, [faction])
    };
  }

  async _goalContext(faction) {
    const s = faction.system;
    this._goals ??= await gatherType("factionGoal");
    return {
      hasGoal: !!s.goal.name,
      reached: s.goal.name && s.goal.progress >= s.goal.target,
      percent: Math.min(100, Math.round(s.goal.progress / s.goal.target * 100)),
      goals: this._goals.map(g => ({ uuid: g.uuid, name: g.name })),
      stats: FACTION_STATS.map(k => ({ key: k, label: `WWN.Faction.stat.${k}`, value: s[k], cost: attributeCost(s[k]) }))
        .map(x => ({ ...x, can: x.cost !== null && x.cost <= s.xp, max: x.cost === null }))
    };
  }

  _onRender(context, options) {
    super._onRender(context, options);
    for (const el of this.element.querySelectorAll("[data-choice]")) {
      el.addEventListener("change", () => { this.picks[el.dataset.choice] = el.value; this.render(); });
    }
    for (const el of this.element.querySelectorAll("[data-asset-location]")) {
      el.addEventListener("change", () => this._moveAsset(el.dataset.assetLocation, el.value.trim()));
    }
    for (const el of this.element.querySelectorAll("[data-goal-field]")) {
      el.addEventListener("change", async () => {
        const value = Math.max(Number(el.min) || 0, Math.floor(Number(el.value) || 0));
        await this.faction.update({ [`system.goal.${el.dataset.goalField}`]: value });
        this.render();
      });
    }
  }

  _onClose(options) {
    super._onClose(options);
    this._turn = null;
    this._catalogue = null;
    this._goals = null;
    this.picks = {};
  }

  async _moveAsset(id, location) {
    const asset = this.faction?.items.get(id);
    if (!asset || samePlace(asset.system.location, location)) return;
    await asset.update({ "system.location": location });
    this.log(L("log.move", { asset: asset.name, location: location || "?" }));
    if (this._turn.step === "action") this._turn.progress.acted = true;
    await this.save();
  }

  static async #onStart() {
    const ids = [...this.element.querySelectorAll("input[name=faction]:checked")].map(i => i.value);
    if (!ids.length) return ui.notifications.warn(L("turn.pickOne"));
    const entries = [];
    const rolls = [];
    for (const id of ids) {
      const roll = await new Roll("1d8").evaluate();
      rolls.push(roll);
      entries.push({ id, initiative: roll.total });
    }
    const order = turnOrder(entries);
    const number = this._turn.number + 1;
    this._turn = { number, active: true, order, index: 0, step: "upkeep", progress: freshProgress(), log: [] };
    await postFactionCard(L("turn.number", { number }), order.map(o => `${game.actors.get(o.id).name}: ${o.initiative}`), rolls);
    await this._beginFaction();
    await this.save();
  }

  /** Healing that happens on its own when a faction's turn starts. */
  async _beginFaction() {
    const faction = this.faction;
    if (!faction?.system.traits.includes("autoRepair")) return;
    const updates = assetsOf(faction).filter(a => a.system.category !== "base" && a.system.hp.value < a.system.hp.max)
      .map(a => ({ _id: a.id, "system.hp.value": a.system.hp.value + 1 }));
    if (!updates.length) return;
    await faction.updateEmbeddedDocuments("Item", updates);
    this.log(L("log.autoRepair", { count: updates.length }));
  }

  static async #onCancel() {
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: L("turn.cancel") }, content: `<div class="wwn-auto wwn-dialog"><p>${L("turn.cancelConfirm")}</p></div>`
    });
    if (!ok) return;
    this._turn = { number: this._turn.number - 1, active: false };
    await this.save();
  }

  /** Ties are the GM's to settle, so waiting factions can be reordered. */
  static async #onMoveUp(event, target) {
    const i = Number(target.dataset.index);
    const { order } = this._turn;
    if (i <= this._turn.index + 1) return;
    [order[i - 1], order[i]] = [order[i], order[i - 1]];
    await this.save();
  }

  static #onGoStep(event, target) {
    return this.save({ step: target.dataset.step });
  }

  static async #onNext() {
    const turn = this._turn;
    const faction = this.faction;
    if (turn.step === "upkeep" && faction && !turn.progress.collected) return ui.notifications.warn(L("turn.collectFirst"));
    if (turn.progress.contests.length) return ui.notifications.warn(L("turn.settleContests"));
    this.picks = {};
    const i = STEPS.indexOf(turn.step);
    const next = faction?.system.paralysed && turn.step === "upkeep" ? "goal" : STEPS[i + 1];
    if (faction && next) return this.save({ step: next });
    await this._endFaction(faction);
    if (turn.index + 1 < turn.order.length) {
      Object.assign(turn, { index: turn.index + 1, step: "upkeep", progress: freshProgress() });
      await this._beginFaction();
      return this.save();
    }
    await this._finishTurn();
  }

  async _endFaction(faction) {
    if (!faction) return;
    const { progress, startedParalysed, number, log } = this._turn;
    if (!progress.didAttack) await countGoal(faction, "peacefulTurns");
    // Paralysis from an abandoned goal costs the turn after the one it was dropped in.
    if (startedParalysed) await faction.update({ "system.paralysed": false });
    const text = log.filter(l => l.faction === faction.name).map(l => l.text).join(" ");
    if (text) await faction.update({ "system.history": [{ turn: number, text }, ...faction.system.toObject().history].slice(0, 30) });
  }

  /** Close the turn: write it up in a journal and tell anything listening. */
  async _finishTurn() {
    const { number, log, order } = this._turn;
    const names = order.map(o => game.actors.get(o.id)?.name).filter(Boolean);
    const html = names.map(name => {
      const lines = log.filter(l => l.faction === name);
      return `<h2>${escapeHtml(name)}</h2><ul>${lines.map(l => `<li>${escapeHtml(l.text)}</li>`).join("") || `<li>${L("turn.quiet")}</li>`}</ul>`;
    }).join("");
    const title = L("turn.journal");
    const folder = await ensureFolder("JournalEntry", L("turn.folder"));
    const journal = game.journal.find(j => j.getFlag(SYSTEM, "factionTurns"))
      ?? await foundry.documents.JournalEntry.implementation.create({ name: title, folder: folder.id, flags: { [SYSTEM]: { factionTurns: true } } });
    await journal.createEmbeddedDocuments("JournalEntryPage", [{
      name: L("turn.number", { number }), type: "text", text: { content: html, format: 1 }, sort: number * 100000
    }]);
    this._turn = { number, active: false };
    await this.save();
    Hooks.callAll("wwn.factionTurn", { number, log });
    ui.notifications.info(L("turn.finished", { number }));
  }

  static async #onCollect() {
    const faction = this.faction;
    const { progress } = this._turn;
    if (progress.collected) return;
    const s = faction.system;
    const income = s.income;
    const due = factionUpkeep(s, assetsOf(faction).map(a => a.system));
    const result = payUpkeep(s.treasure + income, due);
    await faction.update({ "system.treasure": result.treasure });
    this.log(L("log.income", { income, upkeep: due.total - result.unpaidUpkeep - result.lostExcess, treasure: result.treasure }));
    if (result.unpaidUpkeep) this.log(L("log.unpaid", { amount: result.unpaidUpkeep }));
    this._turn.startedParalysed = s.paralysed;
    Object.assign(progress, { collected: true, mustLose: result.lostExcess });
    await this.save();
  }

  static async #onLoseAsset(event, target) {
    const asset = this.faction.items.get(target.dataset.id);
    if (!asset) return;
    this.log(L("log.lost", { asset: asset.name }));
    await asset.delete();
    this._turn.progress.mustLose -= 1;
    await this.save();
  }

  static async #onUseAbility(event, target) {
    const asset = this.faction.items.get(target.dataset.id);
    const { used } = this._turn.progress;
    if (!asset || used.includes(asset.id)) return;
    const cost = asset.system.actionCost;
    const treasure = this.faction.system.treasure;
    if (cost > treasure) return ui.notifications.warn(L("cannot.treasure"));
    if (cost) await this.faction.update({ "system.treasure": treasure - cost });
    used.push(asset.id);
    this.log(L("log.ability", { asset: asset.name }));
    await this.save();
  }

  static async #onToggleStealth(event, target) {
    const asset = this.faction.items.get(target.dataset.id);
    await asset?.update({ "system.stealth": !asset.system.stealth });
    this.render();
  }

  static async #onTreasure(event, target) {
    const treasure = Math.max(0, this.faction.system.treasure + Number(target.dataset.amount));
    await this.faction.update({ "system.treasure": treasure });
    this.render();
  }

  static async #onPickAction(event, target) {
    const { progress } = this._turn;
    if (this._actionTaken(progress) && target.dataset.id !== progress.action) return ui.notifications.warn(L("turn.actionSpent"));
    this.picks = {};
    progress.action = target.dataset.id;
    await this.save();
  }

  /** Read the attack form shared by ordinary attacks and contested bases. */
  async _attackFromForm(attackerFaction, reroll) {
    const value = name => this.element.querySelector(`[name=${name}]`)?.value ?? "";
    const asset = attackerFaction.items.get(value("attacker"));
    const target = await fromUuid(value("target"));
    if (!asset || !target) {
      ui.notifications.warn(L("turn.pickTarget"));
      return null;
    }
    const result = await attackAsset(asset, target, {
      mods: { attacker: value("attackerDice"), defender: value("defenderDice") },
      reroll: reroll && !!this.element.querySelector("[name=reroll]")?.checked
    });
    this.picks = {};
    return { ...result, assetId: asset.id };
  }

  static async #onAttack() {
    const { progress } = this._turn;
    const result = await this._attackFromForm(this.faction, true);
    if (!result) return;
    progress.attacked.push(result.assetId);
    progress.didAttack = true;
    progress.rerolled ||= result.rerolled;
    this.log(result.lines);
    await this.save();
  }

  static async #onContestAttack() {
    const contest = this._turn.progress.contests[0];
    const result = await this._attackFromForm(game.actors.get(contest.factionId), false);
    if (!result) return;
    contest.attacked.push(result.assetId);
    this.log(result.lines);
    if (!this.faction.items.get(contest.baseId)) this._turn.progress.contests = [];
    await this.save();
  }

  static async #onContestPass() {
    const { progress } = this._turn;
    const { baseId } = progress.contests.shift();
    if (!progress.contests.length && this.faction.items.get(baseId)) await countGoal(this.faction, "plantBase");
    this.picks = {};
    await this.save();
  }

  static async #onRepair(event, target) {
    const asset = this.faction.items.get(target.dataset.id);
    const { repairs } = this._turn.progress;
    const line = asset && await repairAsset(asset, repairs[asset.id] ?? 0);
    if (!line) return;
    repairs[asset.id] = (repairs[asset.id] ?? 0) + 1;
    this.log(line);
    await this.save();
  }

  static async #onRepairFaction() {
    if (this._turn.progress.factionRepaired) return;
    const line = await repairFaction(this.faction);
    if (!line) return;
    this._turn.progress.factionRepaired = true;
    this.log(line);
    await this.save();
  }

  static async #onExpand(event, target) {
    const { progress } = this._turn;
    const free = target.dataset.free === "true";
    if (free ? progress.freeExpand : progress.expanded) return;
    const location = this.element.querySelector("[name=expandSite]")?.value;
    const hp = Number(this.element.querySelector("[name=expandHp]")?.value) || 0;
    const result = location && await expandInfluence(this.faction, location, hp, this.factions);
    if (!result) return ui.notifications.warn(L("turn.cannotExpand"));
    progress[free ? "freeExpand" : "expanded"] = true;
    progress.contests = result.contests.map(factionId => ({ factionId, baseId: result.baseId, attacked: [] }));
    this.log(result.lines);
    await this.save();
  }

  static async #onBuy(event, target) {
    if (this._turn.progress.created) return;
    const location = this.element.querySelector("[name=buyLocation]")?.value ?? "";
    const line = await buyAsset(this.faction, target.dataset.uuid, location);
    if (!line) return;
    this._turn.progress.created = true;
    this.log(line);
    await this.save();
  }

  static async #onHide(event, target) {
    const asset = this.faction.items.get(target.dataset.id);
    const line = asset && await hideAsset(asset);
    if (!line) return;
    this._turn.progress.acted = true;
    this.log(line);
    await this.save();
  }

  static async #onSell(event, target) {
    const asset = this.faction.items.get(target.dataset.id);
    if (!asset) return;
    this.log(await sellAsset(asset));
    this._turn.progress.acted = true;
    await this.save();
  }

  static async #onGoalDone() {
    this.log(await completeGoal(this.faction));
    await this.save();
  }

  static async #onGoalDrop() {
    this.log(await abandonGoal(this.faction));
    this._turn.startedParalysed = false;
    await this.save();
  }

  static async #onGoalAdopt() {
    const uuid = this.element.querySelector("[name=newGoal]")?.value;
    if (!uuid) return;
    this.log(await adoptGoal(this.faction, uuid));
    await this.save();
  }

  static async #onRaise(event, target) {
    const s = this.faction.system;
    const key = target.dataset.stat;
    const cost = attributeCost(s[key]);
    if (cost === null || cost > s.xp) return;
    await this.faction.update({ "system.xp": s.xp - cost, [`system.${key}`]: s[key] + 1 });
    this.log(L("log.raise", { stat: L(`stat.${key}`), value: this.faction.system[key] }));
    await this.save();
  }

  static #onOpenSheet(event, target) {
    game.actors.get(target.dataset.id)?.sheet.render(true);
  }
}
