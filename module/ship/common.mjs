/** What every part of the ship tools needs: the ship's state right now, crew checks, content and chat cards. */
import { gatherFlagged, resultText } from "../gm/content.mjs";
import { postTimeCard, esc, F, L } from "../time/chat.mjs";
import { checkBonus, effectiveSkill } from "../rules/effects.mjs";
import { polymathLevel, skillDice } from "../rules/foci.mjs";
import { skillKey } from "../rules/builder.mjs";
import { moraleHolds } from "../rules/checks.mjs";
import { crisisEffects, dailyMiles, headcount, isRowed, manning, monthsOwed, neglect, supplyTons } from "../rules/ships.mjs";

export { esc, F, L };
export const SYSTEM = "wwn-auto";

export const partsOf = ship => ship.items.filter(i => i.type === "shipPart");
export const gunsOf = ship => partsOf(ship).filter(i => ["gun", "unit"].includes(i.system.kind));
export const foeOf = ship => {
  const foe = ship.system.battle.foe ? fromUuidSync(ship.system.battle.foe) : null;
  return foe?.type === "ship" ? foe : null;
};
const skillItem = (actor, name) => actor.items.find(i => i.type === "skill" && skillKey(i.name) === skillKey(name));

/** Everything about a ship that depends on its crew, its upkeep and its troubles. */
export function shipState(ship) {
  const s = ship.system;
  const people = s.people;
  const heads = headcount(s.crew, people.length);
  const months = monthsOwed(s.voyage.careened, s.voyage.refitted);
  const upkeep = neglect(months);
  const hands = manning(heads.able, s.hull.crewMin);
  const rowed = isRowed(s.hull, heads.rowing);
  const crisis = crisisEffects(s.battle.crises.map(c => c.key), rowed);
  const holdTons = s.hold.reduce((n, h) => n + h.tons, 0) + supplyTons(s.supplies, s.hull.size);
  return {
    people, heads, months, hands, rowed, crisis, holdTons,
    failsSail: upkeep.failsSail,
    flying: s.hull.propulsion === "flight",
    // A shattered rig drags on a ship until the fight ends or it is mended.
    grace: s.fit.grace + upkeep.grace + hands.grace - s.battle.sails,
    checks: crisis.check + (s.supplies.stores > 0 ? 0 : -2),
    miles: dailyMiles(s.hull, s.fit.sailMiles, { byOar: s.voyage.byOar, rowing: heads.rowing, speed: upkeep.speed * hands.speed }),
    tons: holdTons + s.fit.partTons, strength: s.strength
  };
}

/** Best attribute and skill for a check, by total bonus. */
export function bestPair(actor, attributes, skills) {
  if (!actor) return null;
  if (actor.type !== "character") return { bonus: actor.system.skill ?? 0, level: actor.system.skill ?? 0, dice: "2d6", label: L("WWN.NPC.skill") };
  const { rules, foci = {}, attributes: scores = {} } = actor.system;
  const specialties = actor.items.filter(i => i.type === "focus" && i.system.skill).map(i => i.system.skill);
  const options = skills.flatMap(name => {
    const item = skillItem(actor, name);
    const level = polymathLevel(foci, effectiveSkill(rules, name, item?.system.level ?? -1), ["punch", "stab", "shoot"].includes(skillKey(name)));
    return attributes.map(a => ({
      skill: name, level, dice: skillDice(foci, name, specialties), bonus: level + (scores[a]?.mod ?? 0) + checkBonus(rules, name),
      label: `${L(`WWN.AttributeAbbr.${a}`)}/${name}-${level}`
    }));
  });
  return options.sort((a, b) => b.bonus - a.bonus)[0];
}

/** The actor in an office, or null when a nameless crewman holds it. */
export const officer = (ship, office) => (ship.system.officers[office] ? fromUuidSync(ship.system.officers[office]) : null);

/** Whoever aboard is best at something. */
export function bestAboard(ship, attributes, skills) {
  const rated = ship.system.people.map(actor => ({ actor, pair: bestPair(actor, attributes, skills) })).sort((a, b) => b.pair.bonus - a.pair.bonus)[0];
  return rated && rated.pair.bonus > ship.system.skill ? rated.actor : null;
}

/** Best skill level aboard, counting the crew's own skill. */
export function bestLevel(ship, skill) {
  return Math.max(ship.system.skill, ...ship.system.people.map(a => bestPair(a, ["int"], [skill]).level));
}

/**
 * A 2d6 check for the ship.
 * @param {object} opts
 * @param {Actor|null} opts.actor   who makes it; null for the crew's own skill
 * @param {boolean} [opts.handling] the check is about speed or agility, so Grace counts
 * @param {number} [opts.bonus]
 */
export async function shipCheck(ship, { actor, attributes, skills, handling = false, bonus = 0 }) {
  const state = shipState(ship);
  const isSail = name => skillKey(name) === "sail";
  const others = skills.filter(s => !isSail(s));
  // With the ship failing them, a crew leans on any other skill that will do. On a tie the earlier skill wins.
  let usable = skills;
  if (others.length && state.failsSail) usable = others;
  else if (others.length && state.crisis.rollTwice) usable = [...others, ...skills.filter(isSail)];
  const pair = bestPair(actor, attributes, usable)
    ?? { bonus: ship.system.skill, level: ship.system.skill, dice: "2d6", label: L("WWN.Ship.crewSkill") };
  const sailing = isSail(pair.skill ?? usable[0]);
  const total = pair.bonus + bonus + state.checks + (handling ? state.grace : 0);
  const roll = await new Roll(`${pair.dice} + @bonus`, { bonus: total }).evaluate();
  const rolls = [roll];
  let result = roll.total;
  if (sailing && state.crisis.rollTwice) {
    const second = await new Roll(`${pair.dice} + @bonus`, { bonus: total }).evaluate();
    rolls.push(second);
    result = Math.min(result, second.total);
  }
  const lost = sailing && state.failsSail;
  return { total: lost ? -Infinity : result, shown: lost ? L("WWN.Ship.failsSail") : result, level: pair.level, rolls, who: actor?.name ?? ship.name, label: pair.label };
}

export const describeCheck = c => F("WWN.Ship.log.check", { who: esc(c.who), label: esc(c.label), total: c.shown });

export function postShipCard(ship, title, lines, { rolls = [], secret = false } = {}) {
  return postTimeCard({ title: esc(title), lines: lines.filter(Boolean), actor: ship, rolls, secret });
}

/** Whether a user may speak for this ship, or for this person aboard it. */
export function mayCommand(user, ship) {
  return user.isGM || ship.testUserPermission(user, "OWNER") || ship.system.people.some(a => a.testUserPermission(user, "OWNER"));
}

/** Roll the crew's Morale. */
export async function checkMorale(ship, reason) {
  const roll = await new Roll("2d6").evaluate();
  const holds = moraleHolds(roll.total, ship.system.morale);
  return { holds, roll, line: F(holds ? "WWN.Ship.log.moraleHolds" : "WWN.Ship.log.moraleBreaks", { ship: esc(ship.name), roll: roll.total, morale: ship.system.morale, reason }) };
}

/** Results of a table a content module provides for ships: "crises", "events", "encounters" or "quick". */
export async function shipTable(kind) {
  const [found] = (await gatherFlagged("RollTable", "shipTable")).filter(t => t.flag === kind);
  return found ? fromUuid(found.uuid) : null;
}

/** Draw a result by total, or roll for it. */
export async function shipResult(kind, total = null) {
  const table = await shipTable(kind);
  if (!table) return null;
  const list = [...table.results];
  const roll = total === null ? await new Roll(table.formula).evaluate() : null;
  const n = total ?? roll.total;
  const result = list.find(r => n >= r.range[0] && n <= r.range[1]);
  return result ? { result, name: resultText(result), text: result.description ?? "", flags: result.flags?.[SYSTEM] ?? {}, roll, list } : null;
}

/** One at random, or null from an empty list. */
export const pickRandom = list => list[Math.floor(Math.random() * list.length)] ?? null;
