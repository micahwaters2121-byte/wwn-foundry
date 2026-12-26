/**
 * Fights between ships. Everything here runs on a GM's client: players ask
 * through the ship sheet (see register.mjs). Range, grapples and the turn are
 * kept on both ships, so either sheet shows the same fight.
 */
import {
  ACUTE, boardingDice, boardingLosses, buryDead, fatalPercent, gunneryHits, inRange, shiftRange, spoilHold, takeCasualties
} from "../rules/ships.mjs";
import {
  F, L, SYSTEM, bestLevel, bestPair, checkMorale, describeCheck, esc, foeOf, gunsOf, officer, partsOf, pickRandom, postShipCard,
  shipCheck, shipResult, shipState
} from "./common.mjs";

const CARD = `systems/${SYSTEM}/templates/ship/gunnery-card.hbs`;
const roll = async (formula, data) => new Roll(formula, data).evaluate();
const battle = patch => Object.fromEntries(Object.entries(patch).map(([k, v]) => [`system.battle.${k}`, v]));
const both = async (a, b, patch) => { for (const s of [a, b]) if (s) await s.update(battle(patch)); };
const has = (ship, boost) => ship.system.battle.boosts.includes(boost);
const FRESH = {
  round: 1, cp: 0, grappled: false, boarding: false, fought: false, won: false, sails: 0, done: false, acting: false,
  bolster: { office: "", cp: 0 }, acted: [], used: [], boosts: [], marks: [], crises: []
};

/* ---------- Harm ---------- */

/** Damage a hull and its crew. Returns what was really lost, for undoing, and lines to report. */
export async function harmShip(ship, { hull = 0, crew = 0 }) {
  const s = ship.system;
  const lines = [];
  const done = { hull: 0, crew: 0 };
  if (hull > 0) {
    done.hull = Math.min(s.hp.value, hull);
    await ship.update({ "system.hp.value": s.hp.value - done.hull });
    lines.push(F("WWN.Ship.log.hull", { ship: esc(ship.name), amount: hull, hp: ship.system.hp.value }));
  }
  if (crew > 0) {
    const before = s.strength;
    const loss = takeCasualties(crew, s.casualties, before.hired);
    done.crew = loss.crew;
    await ship.update({ "system.casualties": loss.casualties });
    lines.push(F("WWN.Ship.log.crew", { ship: esc(ship.name), amount: loss.crew, strength: ship.system.strength.value }));
    if (loss.heroHp && before.heroes) lines.push(F("WWN.Ship.log.heroes", { hp: loss.heroHp }));
    if (ship.system.strength.value <= before.max / 2) lines.push(...await moraleOnce(ship, "half"));
  }
  return { done, lines };
}

/** Morale checks that happen only the first time something goes wrong. */
async function moraleOnce(ship, mark) {
  const { marks, active } = ship.system.battle;
  if (!active || marks.includes(mark)) return [];
  await ship.update(battle({ marks: [...marks, mark] }));
  const check = await checkMorale(ship, L(`WWN.Ship.log.reason.${mark}`));
  return [check.line];
}

/* ---------- Crises ---------- */

const crisisApplies = (ship, key) => ({
  cargo: () => ship.system.hold.length > 0,
  rigging: () => !shipState(ship).rowed,
  misfire: () => gunsOf(ship).some(g => g.system.kind === "gun" && !g.system.disabled)
}[key]?.() ?? true);

/** Put a ship in a crisis: a particular one, or whatever the table says. */
export async function addCrisis(ship, key = null) {
  let drawn = await shipResult("crises");
  if (key && drawn) {
    const result = drawn.list.find(r => r.flags?.[SYSTEM]?.crisis === key);
    drawn = result ? { name: result.name, text: result.description ?? "", flags: { crisis: key } } : null;
  }
  const kind = key ?? drawn?.flags.crisis ?? "other";
  if (kind === "none" || !crisisApplies(ship, kind)) return [F("WWN.Ship.log.noCrisis", { ship: esc(ship.name) })];
  const gun = kind === "misfire" ? pickRandom(gunsOf(ship).filter(g => g.system.kind === "gun" && !g.system.disabled)) : null;
  await gun?.update({ "system.disabled": true });
  const crisis = {
    id: foundry.utils.randomID(), key: kind, name: drawn?.name ?? L("WWN.Ship.crisis"), text: drawn?.text ?? "",
    round: ship.system.battle.round, item: gun?.id ?? ""
  };
  await ship.update(battle({ crises: [...ship.system.toObject().battle.crises, crisis] }));
  return [F("WWN.Ship.log.newCrisis", { ship: esc(ship.name), crisis: esc(crisis.name) }) + (gun ? ` (${esc(gun.name)})` : "")];
}

/** End a crisis. A gun that misfired works again. */
export async function resolveCrisis(ship, id) {
  const crises = ship.system.toObject().battle.crises;
  const crisis = crises.find(c => c.id === id);
  if (!crisis) return null;
  if (crisis.item) await ship.items.get(crisis.item)?.update({ "system.disabled": false });
  await ship.update(battle({ crises: crises.filter(c => c.id !== id) }));
  return crisis;
}

/** What an acute crisis does when nobody dealt with it in time. */
async function crisisStrikes(ship, crisis, rolls) {
  const say = (key, data) => F(`WWN.Ship.log.${key}`, { ship: esc(ship.name), crisis: esc(crisis.name), ...data });
  if (crisis.key === "cargo") {
    const r = await roll("1d10");
    rolls.push(r);
    await ship.update({ "system.hold": spoilHold(ship.system.toObject().hold, r.total * 10) });
    return [say("cargoLost", { percent: r.total * 10 })];
  }
  if (crisis.key === "crew") {
    const r = await roll("1d2");
    rolls.push(r);
    return (await harmShip(ship, { crew: Math.ceil(ship.system.strength.max * r.total / 10) })).lines;
  }
  if (crisis.key === "hull") {
    const r = await roll("1d6");
    rolls.push(r);
    return (await harmShip(ship, { hull: r.total * { small: 1, medium: 2, large: 4 }[ship.system.hull.size] })).lines;
  }
  return [say("crisisStrikes")];
}

/* ---------- Starting and ending ---------- */

/** Two ships sight each other. The better lookout acts first. */
export async function startBattle(ship, foe, { range = "sighted" } = {}) {
  const lines = [];
  const rolls = [];
  let first = true;
  if (foe) {
    const look = s => shipCheck(s, { actor: officer(s, "captain") ?? officer(s, "helmsman"), attributes: ["wis"], skills: ["Sail", "Notice"] });
    let a;
    let b;
    do {
      a = await look(ship);
      b = await look(foe);
    } while (a.total === b.total && Number.isFinite(a.total));
    first = a.total >= b.total;
    rolls.push(...a.rolls, ...b.rolls);
    lines.push(`${esc(ship.name)}: ${describeCheck(a)}`, `${esc(foe.name)}: ${describeCheck(b)}`);
    await foe.update({ ...battle({ ...FRESH, active: true, foe: ship.uuid, range, first: !first }) });
  }
  await ship.update({ ...battle({ ...FRESH, active: true, foe: foe?.uuid ?? "", range, first }) });
  const leader = first ? ship : foe;
  await startTurn(leader);
  lines.push(F("WWN.Ship.log.begins", { range: L(`WWN.Ship.range.${range}`), ship: esc(leader.name) }));
  await postShipCard(ship, L("WWN.Ship.battle"), lines, { rolls });
}

/** Command Points left over are lost; a debt carries on. Bonuses end when their ship's next turn begins. */
async function startTurn(ship) {
  const { cp } = ship.system.battle;
  const owed = Math.min(0, cp);
  await ship.update(battle({
    acting: true, fought: false, acted: [], boosts: [], bolster: { office: "", cp: 0 },
    cp: ship.system.npc ? ship.system.commandPoints + owed : owed
  }));
}

/** End a ship's turn: boarding, sinking, then the other ship, and the end of the round. */
export async function endTurn(ship, { distracted = 0 } = {}) {
  if (!ship.system.battle.active || !ship.system.battle.acting) return { error: L("WWN.Ship.warn.notTurn") };
  const foe = foeOf(ship);
  const lines = [];
  const rolls = [];
  if (foe && ship.system.battle.boarding && !ship.system.battle.fought) await boardingFight(ship, { distracted });
  if (ship.system.hp.value <= 0 && !ship.system.battle.marks.some(m => ["sunk", "hulk"].includes(m))) {
    const r = await roll("1d6");
    rolls.push(r);
    const fate = r.total <= 3 ? "sunk" : "hulk";
    await ship.update(battle({ marks: [...ship.system.battle.marks, fate] }));
    lines.push(F(`WWN.Ship.log.${fate}`, { ship: esc(ship.name) }));
  }
  await ship.update(battle({ acting: false, done: true }));
  if (foe && !foe.system.battle.done) {
    await startTurn(foe);
    lines.push(F("WWN.Ship.log.turn", { ship: esc(foe.name) }));
  } else {
    lines.push(...await endRound(ship, foe, rolls));
  }
  if (lines.length) await postShipCard(ship, L("WWN.Ship.endTurn"), lines, { rolls });
  return {};
}

async function endRound(ship, foe, rolls) {
  const lines = [];
  const { round } = ship.system.battle;
  for (const s of [ship, foe].filter(Boolean)) {
    for (const crisis of s.system.toObject().battle.crises) {
      if (crisis.key === "fire") {
        const r = await roll("1d8");
        rolls.push(r);
        lines.push(...(await harmShip(s, { hull: r.total })).lines);
      } else if (ACUTE.includes(crisis.key) && crisis.round < round) {
        lines.push(...await crisisStrikes(s, crisis, rolls));
        await resolveCrisis(s, crisis.id);
      }
    }
  }
  if (foe && ship.system.battle.range === "beyond") {
    lines.push(L("WWN.Ship.log.escaped"));
    await endBattle(ship);
    return lines;
  }
  await both(ship, foe, { round: round + 1, done: false });
  const next = foe && foe.system.battle.first ? foe : ship;
  await startTurn(next);
  lines.push(F("WWN.Ship.log.round", { round: round + 1, ship: esc(next.name) }));
  return lines;
}

/** The fight is over: crises are dealt with, and some of the fallen die. The rest are back on their feet in a day. */
export async function endBattle(ship) {
  const foe = foeOf(ship);
  for (const s of [ship, foe].filter(Boolean)) {
    const lines = [];
    const rolls = [];
    for (const c of s.system.toObject().battle.crises) await resolveCrisis(s, c.id);
    const { casualties } = s.system;
    if (casualties > 0) {
      const healers = s.system.people.filter(a => a.items.some(i => i.type === "class" && /\bhealer\b/i.test(i.name)) || a.system.foci?.["gifted-chirurgeon"]);
      const r = await roll("1d10");
      rolls.push(r);
      const percent = fatalPercent(r.total, bestLevel(s, "Heal"), healers.length > 0);
      const fallen = Math.round(casualties * percent / 100);
      const { crew, dead } = buryDead(s.system.toObject().crew, fallen);
      await s.update({ "system.crew": crew, "system.casualties": casualties - fallen });
      lines.push(F("WWN.Ship.log.dead", { percent, dead, rest: casualties - fallen }));
    }
    await s.update(battle({ ...FRESH, active: false, foe: "" }));
    await postShipCard(s, F("WWN.Ship.log.over", { ship: s.name }), lines.length ? lines : [L("WWN.Ship.log.noLosses")], { rolls });
  }
}

/* ---------- Boarding ---------- */

/** One round of crew combat. distracted is how much enemy strength the heroes keep busy. */
export async function boardingFight(ship, { distracted = 0 } = {}) {
  const foe = foeOf(ship);
  if (!foe) return { error: L("WWN.Ship.warn.noFoe") };
  if (!ship.system.battle.active || !ship.system.battle.acting) return { error: L("WWN.Ship.warn.notTurn") };
  if (!ship.system.battle.boarding) return { error: L("WWN.Ship.warn.notBoarding") };
  if (ship.system.battle.fought) return { error: L("WWN.Ship.warn.fought") };
  const rolls = [];
  const lines = [];
  const side = async (s, busy = 0) => {
    const state = shipState(s);
    const strength = Math.max(0, state.strength.value * state.crisis.strength - busy);
    const dice = boardingDice(strength);
    const formula = `${dice}${has(s, "glory") ? "d10" : "d6"}`;
    let total = 0;
    if (dice) {
      const first = await roll(formula);
      rolls.push(first);
      total = first.total;
      if (has(s, "pressWon") || has(s, "pressLost")) {
        const second = await roll(formula);
        rolls.push(second);
        total = has(s, "pressWon") ? Math.max(total, second.total) : Math.min(total, second.total);
      }
    }
    const defend = Number(s.system.battle.boosts.find(b => b.startsWith("defend:"))?.split(":")[1]) || 0;
    lines.push(F("WWN.Ship.log.boardingRoll", { ship: esc(s.name), formula: dice ? formula : "0", total }));
    return { dice, total, defend };
  };
  const a = await side(ship);
  const b = await side(foe, distracted);
  const result = boardingLosses(a, b);
  lines.push(result.winner ? F("WWN.Ship.log.boardingWon", { ship: esc((result.winner === "a" ? ship : foe).name) }) : L("WWN.Ship.log.boardingTie"));
  await ship.update(battle({ fought: true, won: ship.system.battle.won || result.winner === "a" }));
  // Defenders who throw the boarders back may cut the grapples too.
  if (result.winner === "b") await foe.update(battle({ won: true }));
  for (const [s, key] of [[ship, "a"], [foe, "b"]]) {
    lines.push(...(await harmShip(s, { crew: result[key] })).lines);
    if (result.winner && result.winner !== key) lines.push(...await moraleOnce(s, "lostFight"));
    if (has(s, "glory") && result.winner !== key) lines.push((await checkMorale(s, L("WWN.Ship.log.reason.glory"))).line);
  }
  await postShipCard(ship, L("WWN.Ship.boardingFight"), lines, { rolls });
  return {};
}

/* ---------- Gunnery ---------- */

/** What a gunner adds to hit: a hero's own bonus, or the weapon's practised crew. */
function aim(ship, part, gunner) {
  if (!gunner) return part.system.hitBonus ?? ship.system.hitBonus;
  const base = gunner.system.attackBonus ?? 0;
  if (gunner.type !== "character") return base;
  const pair = bestPair(gunner, ["dex"], ["Shoot"]);
  return base + (pair.level < 0 ? pair.bonus - 1 : pair.bonus);
}

/** Fire some weapons at the enemy and post the card. */
async function fire(ship, foe, shots) {
  const { range } = ship.system.battle;
  const state = shipState(ship);
  let { boosts } = ship.system.battle;
  const spend = key => {
    if (!boosts.includes(key)) return false;
    boosts = boosts.filter(b => b !== key);
    return true;
  };
  const rows = [];
  const rolls = [];
  for (const shot of shots) {
    const part = ship.items.get(shot.id);
    if (!part || part.system.disabled) continue;
    const load = shot.alt && part.system.alt.damage ? part.system.alt : part.system;
    if (!inRange(load.range, range)) continue;
    const gunner = shot.gunner ? fromUuidSync(shot.gunner) : null;
    const bonus = aim(ship, part, gunner) + (range === "near" ? 2 : 0) + (spend("ready") ? 2 : 0)
      + (boosts.includes("crossT") ? 4 : 0) - (has(foe, "confound") ? 4 : 0) + state.crisis.check;
    const r = await roll("1d20 + @bonus", { bonus });
    rolls.push(r);
    const hit = gunneryHits(r.dice?.[0]?.total ?? null, r.total, foe.system.ac);
    const row = { name: part.name, ammo: shot.alt ? part.system.alt.name : "", by: gunner?.name ?? "", total: r.total, hit, hull: 0, crew: 0, special: "", applied: null, held: false };
    if (hit) {
      if (spend("aimGuns")) row.special = "guns";
      else if (spend("aimSails")) row.special = "sails";
      else {
        const d = await roll(load.damage);
        rolls.push(d);
        row[load.harm] = d.total;
      }
    }
    rows.push(row);
  }
  await ship.update(battle({ boosts }));
  return postGunnery(ship, foe, rows, rolls);
}

async function renderGunnery(data) {
  const rows = data.rows.map((r, index) => ({
    ...r, index, outcome: r.held ? "held" : (r.hit ? "hit" : "miss"),
    result: r.held ? L("WWN.Ship.gunnery.held") : (!r.hit ? L("WWN.Attack.miss")
      : (r.special ? L(`WWN.Ship.gunnery.${r.special}`) : F(r.crew ? "WWN.Ship.gunnery.crew" : "WWN.Ship.gunnery.hull", { amount: r.crew || r.hull }))),
    open: r.hit && !r.held && !r.applied
  }));
  return foundry.applications.handlebars.renderTemplate(CARD, { ...data, rows });
}

async function postGunnery(ship, foe, rows, rolls) {
  const data = { ship: ship.name, shipUuid: ship.uuid, target: foe.name, targetUuid: foe.uuid, ac: foe.system.ac, rows };
  const message = await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor: ship }), content: await renderGunnery(data), rolls,
    sound: CONFIG.sounds.dice, flags: { [SYSTEM]: { gunnery: data } }
  });
  if (game.settings.get(SYSTEM, "autoApplyDamage")) {
    for (let i = 0; i < rows.length; i++) if (rows[i].hit) await settleShot(message, i, "apply");
  }
  return message;
}

/** Apply or undo one hit, or take a crisis in its place. */
export async function settleShot(message, index, action) {
  const data = foundry.utils.deepClone(message.getFlag(SYSTEM, "gunnery"));
  const row = data?.rows[index];
  const target = data ? await fromUuid(data.targetUuid) : null;
  if (!row?.hit || row.held || !target) return {};
  const lines = [];
  const undo = async () => {
    if (!row.applied) return;
    const { hull = 0, crew = 0, sails = 0, disabled = "" } = row.applied;
    await target.update({
      "system.hp.value": Math.min(target.system.hp.max, target.system.hp.value + hull),
      "system.casualties": Math.max(0, target.system.casualties - crew),
      "system.battle.sails": Math.max(0, target.system.battle.sails - sails)
    });
    if (disabled) await target.items.get(disabled)?.update({ "system.disabled": false });
    row.applied = null;
  };
  if (action === "undo") await undo();
  if (action === "apply" && !row.applied) {
    if (row.special === "guns") {
      const gun = pickRandom(gunsOf(target).filter(g => g.system.kind === "gun" && !g.system.disabled));
      await gun?.update({ "system.disabled": true });
      row.applied = { disabled: gun?.id ?? "" };
      lines.push(gun ? F("WWN.Ship.log.gunOut", { gun: esc(gun.name) }) : L("WWN.Ship.log.noGuns"));
    } else if (row.special === "sails") {
      const immune = shipState(target).rowed;
      if (!immune) await target.update(battle({ sails: target.system.battle.sails + 1 }));
      row.applied = { sails: immune ? 0 : 1 };
      lines.push(immune ? L("WWN.Ship.log.rowed") : F("WWN.Ship.log.sails", { ship: esc(target.name), penalty: target.system.battle.sails }));
    } else {
      const harm = await harmShip(target, row);
      row.applied = harm.done;
      lines.push(...harm.lines);
    }
  }
  if (action === "hold") {
    const b = target.system.toObject().battle;
    if (b.acted.some(a => a.effect === "holdCourse")) return { error: L("WWN.Ship.warn.heldAlready") };
    await undo();
    row.held = true;
    await target.update(battle({ acted: [...b.acted, { who: "office:captain", effect: "holdCourse", department: "captain", general: false }] }));
    lines.push(...await addCrisis(target));
  }
  await message.update({ content: await renderGunnery(data), [`flags.${SYSTEM}.gunnery`]: data });
  if (lines.length) await postShipCard(target, target.name, lines);
  return {};
}

/* ---------- Actions ---------- */

/** An opposed check against the enemy ship. */
async function opposed(c, mine, theirs) {
  const { ship, foe } = c;
  const sails = o => o.skills.length === 1 && o.skills[0] === "Sail";
  const here = shipState(ship);
  const there = shipState(foe);
  // Nothing on the water keeps up with a flying ship, and a grappled one can't be steered.
  if (sails(mine) && sails(theirs) && here.flying !== there.flying) {
    const won = here.flying;
    return { won, tie: false, lines: [L(won ? "WWN.Ship.log.fliesPast" : "WWN.Ship.log.outflown")], rolls: [] };
  }
  if (sails(theirs) && foe.system.battle.grappled) return { won: true, tie: false, lines: [L("WWN.Ship.log.heldFast")], rolls: [] };
  const a = await shipCheck(ship, { actor: c.actor, ...mine });
  const b = await shipCheck(foe, { actor: officer(foe, theirs.office), ...theirs });
  const won = a.total > b.total;
  return {
    won, tie: a.total === b.total, level: a.level, rolls: [...a.rolls, ...b.rolls],
    lines: [describeCheck(a), `${esc(foe.name)}: ${describeCheck(b)}`, L(won ? "WWN.Roll.success" : "WWN.Roll.failure")]
  };
}

/** A check against a difficulty. */
async function against(c, difficulty, options) {
  const check = await shipCheck(c.ship, { actor: c.actor, ...options });
  const won = check.total >= difficulty;
  return {
    won, level: check.level, rolls: check.rolls,
    lines: [describeCheck(check), `${F("WWN.Check.difficulty", { value: difficulty })}: ${L(won ? "WWN.Roll.success" : "WWN.Roll.failure")}`]
  };
}

const STEER = { attributes: ["int", "dex"], skills: ["Sail"], handling: true };
const LEAD = { attributes: ["cha"], skills: ["Lead"] };
const usedBefore = c => c.ship.system.battle.used.filter(u => u === c.effect).length;
const steer = (c, mine = STEER) => opposed(c, mine, { ...STEER, office: "helmsman" });
/** An officer's own level in the better of some skills; the crew's skill bonus where nobody is named. */
const levelIn = (c, skills) => Math.max(...skills.map(k => (c.actor ? bestPair(c.actor, ["int"], [k]).level : c.ship.system.skill)));

/** Effects that need an enemy in sight. */
const NEEDS_FOE = ["confound", "crossT", "ram", "setCourse", "grapple", "fireAll", "fireReady", "aimGuns", "aimSails", "engage", "cutGrapples", "defend", "press", "glory"];

/** Each returns {lines, rolls, gain, boost, error}. */
const EFFECTS = {
  bolster: c => ({
    lines: [F("WWN.Ship.log.bolster", { office: L(`WWN.Ship.office.${c.opts.office}`) })], after: battle({ bolster: { office: c.opts.office, cp: 2 } })
  }),
  holdCourse: () => ({ error: L("WWN.Ship.warn.holdFromCard") }),
  async intoFire(c) {
    const gain = Math.max(0, levelIn(c, ["Lead"]) + 1);
    return { lines: [...await addCrisis(c.ship, "crew"), F("WWN.Ship.log.gain", { cp: gain })], gain };
  },
  async confound(c) {
    const r = await steer(c);
    return { ...r, boost: r.won ? "confound" : null };
  },
  async crossT(c) {
    const r = await steer(c);
    return { ...r, boost: r.won ? "crossT" : null };
  },
  async ram(c) {
    const ram = partsOf(c.ship).find(p => p.system.kind === "ram" && !p.system.disabled);
    if (!ram || !shipState(c.ship).rowed) return { error: L("WWN.Ship.warn.noRam") };
    if (c.ship.system.battle.range !== "near") return { error: L("WWN.Ship.warn.ramRange") };
    if (shipState(c.foe).flying) return { error: L("WWN.Ship.warn.flying") };
    const r = await steer(c);
    if (!r.won) return r;
    await both(c.ship, c.foe, { range: "abreast", ...(c.opts.grapple ? { grappled: true } : {}) });
    const damage = await roll(ram.system.damage);
    await postGunnery(c.ship, c.foe, [{ name: ram.name, ammo: "", by: "", total: null, hit: true, hull: damage.total, crew: 0, special: "", applied: null, held: false }], [damage]);
    return r;
  },
  async setCourse(c) {
    const { range } = c.ship.system.battle;
    const closer = c.opts.direction === "closer";
    const next = shiftRange(range, closer);
    if (next === range) return { error: L("WWN.Ship.warn.noCloser") };
    if (next === "abreast" && shipState(c.foe).flying && !shipState(c.ship).flying) return { error: L("WWN.Ship.warn.flying") };
    const r = await steer(c);
    if (r.won) {
      await both(c.ship, c.foe, { range: next });
      r.lines.push(F("WWN.Ship.log.range", { range: L(`WWN.Ship.range.${next}`) }));
    }
    return r;
  },
  async damageControl(c) {
    const r = await against(c, 7 + usedBefore(c), { attributes: ["int"], skills: ["Craft", "Sail"] });
    if (r.won) {
      const { hp } = c.ship.system;
      const healed = Math.min(hp.max - hp.value, 3 * Math.max(0, r.level));
      await c.ship.update({ "system.hp.value": hp.value + healed });
      r.lines.push(F("WWN.Ship.log.repaired", { amount: healed, hp: c.ship.system.hp.value }));
    }
    return r;
  },
  async emergencyRepair(c) {
    const part = c.opts.item && c.opts.item !== "sails" ? c.ship.items.get(c.opts.item) : null;
    if (!part?.system.disabled && !c.ship.system.battle.sails) return { error: L("WWN.Ship.warn.nothingBroken") };
    const r = await against(c, 8 + usedBefore(c), { attributes: ["int"], skills: ["Craft", "Sail"] });
    if (r.won) {
      if (part) await part.update({ "system.disabled": false });
      else await c.ship.update(battle({ sails: c.ship.system.battle.sails - 1 }));
      r.lines.push(F("WWN.Ship.log.mended", { name: esc(part?.name ?? L("WWN.Ship.rigging")) }));
    }
    return r;
  },
  async grapple(c) {
    if (c.ship.system.battle.range !== "abreast") return { error: L("WWN.Ship.warn.abreast") };
    const hands = { attributes: ["str", "dex"], skills: ["Sail"], handling: true };
    const r = await opposed(c, { ...hands, bonus: 2 + c.ship.system.fit.boarding }, { ...hands, office: "bosun", bonus: c.foe.system.fit.boarding });
    if (r.won) await both(c.ship, c.foe, { grappled: true });
    return r;
  },
  async stepLively(c) {
    if (c.ship.system.battle.acted.some(a => a.department === "bosun")) return { error: L("WWN.Ship.warn.onlyAction") };
    const r = await against(c, 9, { attributes: ["cha"], skills: ["Sail", "Lead"] });
    const gain = r.won ? Math.max(1, r.level + 1) : 1;
    return { ...r, gain, lines: [...r.lines, F("WWN.Ship.log.gain", { cp: gain })] };
  },
  async tend(c) {
    const r = await against(c, 8 + usedBefore(c), { attributes: ["cha"], skills: ["Heal"] });
    if (r.won) {
      const bonus = r.level >= 0 ? r.level : -1;
      const heal = await roll("1d6 + @bonus", { bonus });
      r.rolls.push(heal);
      const back = Math.min(c.ship.system.casualties, Math.max(0, heal.total));
      await c.ship.update({ "system.casualties": c.ship.system.casualties - back });
      r.lines.push(F("WWN.Ship.log.tended", { amount: back }));
    }
    return r;
  },
  async fireAll(c) {
    if (!c.opts.shots?.length) return { error: L("WWN.Ship.warn.noGuns") };
    await fire(c.ship, c.foe, c.opts.shots);
    return { quiet: true };
  },
  async fireReady(c) {
    if (!c.opts.shots?.length) return { error: L("WWN.Ship.warn.noGuns") };
    const count = Math.max(1, levelIn(c, ["Shoot", "Lead"]));
    if (c.opts.shots.length > count) return { error: F("WWN.Ship.warn.tooManyGuns", { count }) };
    await fire(c.ship, c.foe, c.opts.shots);
    return { quiet: true };
  },
  ready: () => ({ lines: [L("WWN.Ship.log.ready")], boost: "ready" }),
  async aimGuns(c) {
    const r = await steer(c, { attributes: ["int", "dex"], skills: ["Shoot"] });
    return { ...r, boost: r.won ? "aimGuns" : null };
  },
  async aimSails(c) {
    if (shipState(c.foe).rowed) return { error: L("WWN.Ship.log.rowed") };
    const r = await steer(c, { attributes: ["int", "dex"], skills: ["Shoot"] });
    return { ...r, boost: r.won ? "aimSails" : null };
  },
  engage(c) {
    if (!c.ship.system.battle.grappled) return { error: L("WWN.Ship.warn.notGrappled") };
    return { lines: [L("WWN.Ship.log.engaged")], after: battle({ boarding: true }) };
  },
  async cutGrapples(c) {
    if (!c.ship.system.battle.grappled) return { error: L("WWN.Ship.warn.notGrappled") };
    if (!c.ship.system.battle.won && !c.opts.allow) return { error: L("WWN.Ship.warn.notWon") };
    await both(c.ship, c.foe, { grappled: false, boarding: false, won: false });
    return { lines: [L("WWN.Ship.log.cut")] };
  },
  async defend(c) {
    const r = await opposed(c, { ...LEAD, bonus: c.ship.system.fit.boarding }, { ...LEAD, office: "arms", bonus: c.foe.system.fit.boarding });
    const level = c.actor?.system.level ?? c.actor?.system.hd ?? 1;
    return { ...r, boost: r.won ? `defend:${Math.max(0, Math.floor(level) + levelIn(c, ["Lead"]))}` : null };
  },
  async press(c) {
    const r = await opposed(c, { ...LEAD, bonus: c.ship.system.fit.boarding }, { ...LEAD, office: "arms", bonus: c.foe.system.fit.boarding });
    return { ...r, boost: r.tie ? null : (r.won ? "pressWon" : "pressLost") };
  },
  async glory(c) {
    const r = await against(c, 10, { ...LEAD, bonus: c.ship.system.fit.boarding });
    if (!r.won) r.lines.push((await checkMorale(c.ship, L("WWN.Ship.log.reason.glory"))).line);
    return { ...r, boost: r.won ? "glory" : null };
  },
  async beyond(c) {
    const r = await against(c, 9, { attributes: [c.opts.attribute], skills: [c.opts.skill], handling: c.opts.skill === "Sail" });
    const gain = r.won ? Math.max(1, r.level + 1) : -1;
    return { ...r, gain, lines: [...r.lines, F("WWN.Ship.log.gain", { cp: gain })] };
  },
  async crisis(c) {
    const crisis = c.ship.system.battle.crises.find(x => x.id === c.opts.crisis);
    if (!crisis) return { error: L("WWN.Ship.warn.noCrisis") };
    const r = await against(c, c.opts.difficulty, { attributes: [c.opts.attribute], skills: [c.opts.skill] });
    if (r.won) await resolveCrisis(c.ship, crisis.id);
    r.lines.unshift(`<strong>${esc(crisis.name)}</strong>`);
    r.lines.push(L(r.won ? "WWN.Ship.log.crisisOver" : "WWN.Ship.log.crisisStays"));
    return r;
  },
  duty: () => ({ lines: [F("WWN.Ship.log.gain", { cp: 1 })], gain: 1 }),
  fight: () => ({ lines: [L("WWN.Ship.log.fight")] }),
  deed: () => ({ lines: [L("WWN.Ship.log.deed")] })
};

/**
 * Take a ship action.
 * @param {Actor} ship
 * @param {object} request
 * @param {string} request.action   uuid of the shipAction item
 * @param {string} request.who      an actor's uuid, or "office:gunner" for a nameless officer
 * @param {object} [request.opts]   choices made in the dialog
 * @returns {Promise<{error?: string}>}
 */
export async function performAction(ship, { action: uuid, who, opts = {} }) {
  const action = await fromUuid(uuid);
  if (action?.type !== "shipAction") return { error: L("WWN.Ship.warn.noAction") };
  const { department, cost, effect, limit } = action.system;
  const b = ship.system.battle;
  const foe = foeOf(ship);
  const general = department === "general";
  if (!b.active || !b.acting) return { error: L("WWN.Ship.warn.notTurn") };
  if (b.marks.some(m => ["sunk", "hulk"].includes(m))) return { error: L("WWN.Ship.warn.wrecked") };
  if (NEEDS_FOE.includes(effect) && !foe) return { error: L("WWN.Ship.warn.noFoe") };
  if (department === "helmsman" && b.grappled) return { error: L("WWN.Ship.warn.grappled") };
  if (department === "helmsman" && b.sails >= 3 && !shipState(ship).rowed) return { error: L("WWN.Ship.warn.noSails") };
  const mine = b.acted.filter(a => a.who === who);
  if (mine.some(a => a.general) || (general && mine.length)) return { error: L("WWN.Ship.warn.acted") };
  if ((limit === "round" && b.acted.some(a => a.effect === effect)) || (limit === "battle" && b.used.includes(effect))) return { error: L("WWN.Ship.warn.limit") };
  // Hurrying the deck crew along leaves no time for the bosun's other work.
  if (department === "bosun" && b.acted.some(a => a.effect === "stepLively")) return { error: L("WWN.Ship.warn.onlyAction") };
  const bolster = b.bolster.office === department ? b.bolster.cp : 0;
  if (cost > 0 && cost > b.cp + bolster) return { error: F("WWN.Ship.warn.cp", { cost }) };

  const actor = who?.startsWith("office:") ? null : fromUuidSync(who);
  const run = EFFECTS[effect] ?? EFFECTS.deed;
  const result = await run({ ship, foe, actor, who, effect, opts });
  if (result.error) return result;

  const now = ship.system.toObject().battle;
  const fromBolster = Math.min(bolster, cost);
  await ship.update({
    ...battle({
      cp: now.cp - (cost - fromBolster) + (result.gain ?? 0),
      bolster: { ...now.bolster, cp: now.bolster.cp - fromBolster },
      acted: [...now.acted, { who, effect, department, general }],
      used: [...now.used, effect],
      boosts: result.boost && !now.boosts.includes(result.boost) ? [...now.boosts, result.boost] : now.boosts
    }),
    ...(result.after ?? {})
  });
  if (!result.quiet) {
    const title = `${actor?.name ?? (general ? ship.name : L(`WWN.Ship.office.${department}`))}: ${action.name}`;
    await postShipCard(ship, title, result.lines, { rolls: result.rolls ?? [] });
  }
  return {};
}
