/**
 * Torches, lanterns and magical lights carried by characters. Each actor keeps
 * its lights in a flag; the active GM burns them down as time passes.
 */
import { LIGHTS, burn, lightKind, turnsLeft } from "../rules/dungeon.mjs";
import { SYSTEM } from "./clock.mjs";
import { esc, F, L, postTimeCard } from "./chat.mjs";
import { isLeadGM } from "../lead-window.mjs";

export const lightsOf = actor => actor.getFlag(SYSTEM, "lights") ?? [];

/** Torches or flasks an item still holds. Bundles count uses in a flag; loose ones go by quantity. */
function usesLeft(item, bundle) {
  const quantity = item.system.quantity ?? 1;
  if (bundle === 1) return quantity;
  return Math.max(0, quantity * bundle - (item.getFlag(SYSTEM, "lightsUsed") ?? 0));
}

async function spend(item, bundle) {
  if (bundle === 1) return item.update({ "system.quantity": Math.max(0, item.system.quantity - 1) });
  return item.setFlag(SYSTEM, "lightsUsed", (item.getFlag(SYSTEM, "lightsUsed") ?? 0) + 1);
}

/** What the actor could light now. */
export function lightChoices(actor) {
  const gear = actor.items.filter(i => i.system.isPhysical).map(item => ({ item, found: lightKind(item.name) })).filter(g => g.found);
  const oil = gear.filter(g => g.found.kind === "oil").reduce((n, g) => n + usesLeft(g.item, 1), 0);
  const choices = [];
  for (const { item, found } of gear) {
    if (found.kind === "torch") {
      const left = usesLeft(item, found.bundle);
      if (left) choices.push({ key: item.id, label: F("WWN.Light.torchLeft", { count: left }) });
    } else if (found.kind === "lantern" && (item.system.quantity ?? 1) > 0) {
      const left = oil + (found.bundle ? usesLeft(item, found.bundle) : 0);
      choices.push({ key: item.id, label: F("WWN.Light.lanternLeft", { count: left }), disabled: !left });
    }
  }
  choices.push({ key: "magic", label: L("WWN.Light.magic") });
  return choices;
}

/** Light something: uses up the torch or a flask of oil. */
export async function lightSource(actor, key) {
  let kind = "magic";
  if (key !== "magic") {
    const item = actor.items.get(key);
    const found = lightKind(item?.name);
    if (!found) return;
    kind = found.kind;
    let fuel = item;
    let bundle = found.bundle;
    if (kind === "lantern" && !(bundle && usesLeft(item, bundle))) {
      fuel = actor.items.find(i => i.system.isPhysical && lightKind(i.name)?.kind === "oil" && i.system.quantity > 0);
      bundle = 1;
    }
    if (!fuel || !usesLeft(fuel, bundle)) return ui.notifications.warn(F("WWN.Light.noFuel", { name: actor.name }));
    await spend(fuel, bundle);
  }
  const { seconds } = LIGHTS[kind];
  const light = { id: foundry.utils.randomID(), kind, remaining: seconds, max: seconds, lit: true };
  await saveLights(actor, [...lightsOf(actor), light]);
}

/** Put a light out, or light it again with the time it has left. */
export const toggleLight = (actor, id) => saveLights(actor, lightsOf(actor).map(l => (l.id === id ? { ...l, lit: !l.lit } : l)));
export const dropLight = (actor, id) => saveLights(actor, lightsOf(actor).filter(l => l.id !== id));

async function saveLights(actor, lights) {
  await actor.setFlag(SYSTEM, "lights", lights);
  await updateTokens(actor, lights);
}

/** Give the actor's tokens the light they carry, or their usual light when it is out. */
async function updateTokens(actor, lights) {
  const lit = lights.find(l => l.lit);
  const source = lit && LIGHTS[lit.kind];
  const light = source
    ? { bright: source.bright, dim: source.dim, color: source.color, alpha: 0.3, animation: source.animation }
    : (actor.prototypeToken?.light?.toObject?.() ?? { bright: 0, dim: 0 });
  const tokens = actor.getDependentTokens?.() ?? actor.getActiveTokens(false, true);
  for (const token of tokens) {
    if (token.isOwner ?? true) await token.update({ light });
  }
}

/** Lights for display, with the turns each has left. */
export function describeLights(actor) {
  return lightsOf(actor).map(l => ({
    ...l,
    label: L(`WWN.Light.kind.${l.kind}`),
    turns: turnsLeft(l.remaining),
    text: l.remaining == null ? L("WWN.Light.forever") : F("WWN.Light.turns", { count: turnsLeft(l.remaining) }),
    pct: l.remaining == null ? 100 : Math.round((l.remaining / l.max) * 100)
  }));
}

async function burnAll(seconds) {
  for (const actor of game.actors) {
    const all = lightsOf(actor);
    const lit = all.filter(l => l.lit);
    if (!lit.some(l => l.remaining != null)) continue;
    const result = burn(lit, seconds);
    const kept = new Map(result.lights.map(l => [l.id, l]));
    const lights = all.filter(l => !l.lit || kept.has(l.id)).map(l => kept.get(l.id) ?? l);
    if (result.out.length) await saveLights(actor, lights);
    else await actor.setFlag(SYSTEM, "lights", lights);
    const lines = [
      ...result.out.map(l => F("WWN.Light.out", { name: esc(actor.name), light: L(`WWN.Light.kind.${l.kind}`) })),
      ...result.low.map(l => F("WWN.Light.low", { name: esc(actor.name), light: L(`WWN.Light.kind.${l.kind}`) }))
    ];
    if (lines.length) await postTimeCard({ title: L("WWN.Light.title"), lines, actor });
  }
}

export function registerLights() {
  // One batch at a time, so quick clicks can't burn from a stale value.
  let queue = Promise.resolve();
  Hooks.on("wwn.timePassed", ({ seconds }) => {
    if (!isLeadGM()) return;
    queue = queue.then(() => burnAll(seconds)).catch(err => console.error("wwn-auto | Burning lights failed", err));
  });
}
