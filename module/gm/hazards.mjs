/**
 * The Hazards tab of the GM tools: falls, bad air, poison and a party on the
 * run (WWN core rules, pp.49 and 52). Damage lands from the chat cards.
 */
import { postCheck, postNotice } from "../combat/check-card.mjs";
import { postContest, rollSide } from "../combat/contest.mjs";
import { postSpellCard } from "../combat/spell-card.mjs";
import {
  airRounds, beats, chaseModifiers, fallDice, leapDifficulty, poisonDamage, slowestSide, speedOf, suffocationDamage
} from "../rules/hazards.mjs";
import { isSecretCreature } from "../secrecy.mjs";
import { bestPair } from "../character/best-pair.mjs";
import { dungeon, explorers, takeTurns } from "../time/dungeon.mjs";

const T = (key, data) => (data ? game.i18n.format(`WWN.Hazard.${key}`, data) : game.i18n.localize(`WWN.Hazard.${key}`));
const esc = text => foundry.utils.escapeHTML(text);

/** What the tab starts with. */
export const HAZARD_DEFAULTS = {
  feet: 20, leap: false, spikes: "0", still: false, potency: "half", strain: "0", difficulty: "10", plan: "0", slowest: "auto", useTurn: true
};

/** The creatures a hazard strikes: the selected tokens, or the targeted ones when none are selected. */
export function chosenTokens() {
  const tokens = canvas.tokens?.controlled?.length ? canvas.tokens.controlled : [...game.user.targets ?? []];
  return tokens.filter(t => t.actor?.system.hp);
}

const speed = actor => (actor.type === "character" ? actor.system.encumbrance.move : speedOf(actor.system.move));

/** The two sides of a chase: the exploring party, and every chosen creature that isn't in it. */
function chaseSides() {
  const party = explorers();
  const pursuers = chosenTokens().map(t => t.actor).filter(a => !party.includes(a) && a.type !== "character");
  return { party, pursuers, slowest: slowestSide(party.map(speed), pursuers.map(speed)) };
}

const names = list => list.map(a => a.name).join(", ");

export function hazardsContext(hazard) {
  const { party, pursuers, slowest } = chaseSides();
  const steps = (key, values) => Object.fromEntries(values.map(v => [v, T(`${key}.${v}`)]));
  return {
    ...hazard,
    struck: chosenTokens().map(t => t.name).join(", "),
    party: names(party), pursuers: names(pursuers), canChase: party.length > 0 && pursuers.length > 0,
    inSite: dungeon().active,
    fallNote: T("fallNote", { dice: `${fallDice(hazard.feet, { spikes: hazard.spikes })}d6`, difficulty: leapDifficulty(hazard.feet) }),
    spikeChoices: steps("spikesBy", [0, 1, 2, 3]),
    potencies: steps("potency", ["half", "deadly"]),
    strains: Object.fromEntries([0, 1, 2, 3, 4].map(n => [n, String(n)])),
    difficulties: steps("difficulty", [10, 12]),
    plans: steps("plan", [0, 1, 2]),
    slowestChoices: {
      auto: T("slowest.auto", { side: T(`side.${slowest || "neither"}`) }),
      party: T("side.party"), pursuers: T("side.pursuers"), neither: T("side.neither")
    }
  };
}

/** One creature's card, with the damage and any save on it. */
function hazardCard(token, { name, img, damage, save = "", lines, poison = null }) {
  const { actor } = token;
  return postSpellCard(actor, {
    name, img, uuid: actor.uuid,
    system: { damage: String(damage), save, onSave: save ? "negate" : "none", mundane: true, description: "" }
  }, lines.map(esc), {
    noBonus: true, poison, hook: "wwn.hazard", targets: [{ tokenUuid: token.document?.uuid ?? null, name: token.name, actor }]
  });
}

/** Everyone chosen falls, each with their own dice. A controlled leap may halve the distance. */
export async function rollFalls({ feet, leap, spikes }) {
  for (const token of chosenTokens()) {
    let halved = false;
    if (leap) {
      const difficulty = leapDifficulty(feet);
      const pair = bestPair(token.actor, ["dex", "str"], ["exert"]);
      const roll = await new Roll(`${pair.dice} + @bonus`, { bonus: pair.bonus }).evaluate();
      halved = roll.total >= difficulty;
      await postCheck({
        actor: token.actor, roll, label: `${token.name}: ${T("leap")}`, target: game.i18n.format("WWN.Check.difficulty", { value: difficulty }),
        success: halved, hook: "wwn.skillCheck", data: { skill: "Exert", difficulty }, secret: isSecretCreature(token.actor)
      });
    }
    const dice = fallDice(feet, { halved, spikes });
    const line = T(halved ? "fallsHalved" : "falls", { name: token.name, feet });
    if (!dice) await postNotice({ actor: token.actor, label: T("fall"), lines: [esc(line), T("unhurt")] });
    else await hazardCard(token, { name: T("fall"), img: "icons/svg/falling.svg", damage: `${dice}d6`, lines: [line] });
  }
}

/** Say how long everyone chosen can hold out without air. */
export function airNotice({ still }) {
  const round = game.combat?.started ? game.combat.round : null;
  const lines = chosenTokens().map(({ name, actor }) => {
    const rounds = airRounds(actor.system.attributes?.con?.value, { still });
    return esc(round === null ? T("air", { name, rounds }) : T("airUntil", { name, rounds, round: round + rounds - 1 }));
  });
  return postNotice({ actor: null, label: T("suffocation"), lines: [...lines, T("airAfter")] });
}

/** A round out of air for everyone chosen: a Physical save, or damage by level or hit dice. */
export async function rollSuffocation() {
  for (const token of chosenTokens()) {
    const { level, hd } = token.actor.system;
    await hazardCard(token, {
      name: T("suffocation"), img: "icons/svg/silenced.svg", damage: suffocationDamage(level ?? hd), save: "physical", lines: [T("outOfAir", { name: token.name })]
    });
  }
}

/** Everyone chosen is poisoned: a Physical save, or the poison's damage and System Strain. */
export async function rollPoison({ potency, strain, difficulty }) {
  for (const token of chosenTokens()) {
    const minutes = (await new Roll("1d6").evaluate()).total;
    const poison = { strain: Number(strain) || 0, minutes, difficulty: Number(difficulty) };
    const lines = [T(`poisoned.${potency}`, { name: token.name })];
    if (poison.strain && token.actor.system.strain) lines.push(T("poisonStrain", { strain: poison.strain }));
    lines.push(T("poisonDeath", poison));
    await hazardCard(token, {
      name: T("poison"), img: "icons/svg/poison.svg", damage: poisonDamage(token.actor.system.hp.max, potency === "deadly"), save: "physical", lines, poison
    });
  }
}

/** The best Dex/Exert on one side. */
const runner = list => list.map(actor => ({ actor, pair: bestPair(actor, ["dex"], ["exert"]) })).sort((a, b) => b.pair.bonus - a.pair.bonus)[0];

/** The party runs for it: one opposed Dex/Exert check. */
export async function rollChase({ plan, slowest, useTurn }) {
  const { party, pursuers, slowest: found } = chaseSides();
  if (!party.length || !pursuers.length) return ui.notifications.warn(T("noChase"));
  const slow = slowest === "auto" ? found : slowest;
  const mods = chaseModifiers({ party: party.length, pursuers: pursuers.length, plan, slowest: slow });
  const best = { party: runner(party), pursuers: runner(pursuers) };
  const us = await rollSide(best.party.actor, best.party.pair, mods.party);
  const them = await rollSide(best.pursuers.actor, best.pursuers.pair, mods.pursuers);
  const escaped = beats(us.total, them.total, { pc: true });
  const lines = [T(escaped ? "escaped" : "caught")];
  if (party.length < pursuers.length) lines.push(T("outnumbered"));
  if (Number(plan)) lines.push(T("planned", { bonus: plan }));
  if (["party", "pursuers"].includes(slow)) lines.push(T(`slow.${slow}`));
  const spend = escaped && useTurn && dungeon().active;
  if (escaped && !spend) lines.push(T("turnReminder"));
  const message = await postContest({
    actor: best.party.actor, label: T("chase"), sides: [us, them], lines, data: { kind: "chase", won: escaped }
  });
  if (spend) await takeTurns(1, T("chaseTurn"));
  return message;
}

/** The tab's buttons. */
export const HAZARD_ROLLS = { fall: rollFalls, air: airNotice, suffocate: rollSuffocation, poison: rollPoison, chase: rollChase };
