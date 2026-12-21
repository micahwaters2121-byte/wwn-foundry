/**
 * Animation bridge: plays JB2A (or any Sequencer database) effects for WWN
 * attacks, spells and arts. Needs the Sequencer module; does nothing without it.
 */
import { ANIMATIONS, ON_TOKEN, isFilePath, spellCategory, weaponCategory } from "./catalog.mjs";

const SYSTEM = "wwn-auto";

export function registerAnimationBridge() {
  game.settings.register(SYSTEM, "animations", {
    name: "WWN.Settings.animations.name",
    hint: "WWN.Settings.animations.hint",
    scope: "client",
    config: true,
    type: Boolean,
    default: true
  });
  game.settings.register(SYSTEM, "animateMisses", {
    name: "WWN.Settings.animateMisses.name",
    hint: "WWN.Settings.animateMisses.hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: true
  });

  Hooks.on("wwn.attack", data => play(() => attackSequence(data)));
  Hooks.on("wwn.spell", data => play(() => castSequence(data, "spell")));
  Hooks.on("wwn.art", data => play(() => castSequence(data, "art")));
}

function ready() {
  return game.settings.get(SYSTEM, "animations") && game.modules.get("sequencer")?.active && globalThis.Sequence;
}

async function play(build) {
  if (!ready()) return;
  try {
    const sequence = await build();
    if (sequence) await sequence.play();
  } catch (err) {
    console.warn("wwn-auto | animation failed", err);
  }
}

/** The item's own animation settings, from its sheet. */
function override(item) {
  return item?.flags?.[SYSTEM]?.animation ?? {};
}

/** First candidate the installed packs know, or a file path as given. */
export function resolveAnimation(candidates) {
  for (const key of candidates.filter(Boolean)) {
    if (isFilePath(key)) return key;
    if (globalThis.Sequencer?.Database?.entryExists(key)) return key;
  }
  return null;
}

function sourceToken(actor) {
  const speaker = ChatMessage.getSpeaker({ actor });
  return canvas.tokens?.get(speaker.token) ?? actor?.getActiveTokens?.()[0] ?? null;
}

function addSound(sequence, item) {
  const sound = override(item).sound;
  if (sound) sequence.sound().file(sound);
}

async function attackSequence({ actor, item, melee, targets }) {
  const own = override(item);
  if (own.off) return null;
  const source = sourceToken(actor);
  if (!source || !targets?.length) return null;
  const file = resolveAnimation([own.file, ...ANIMATIONS[weaponCategory(item ? { name: item.name, skill: item.system?.skill } : null, melee)], ...ANIMATIONS.melee]);
  if (!file) return null;
  const showMiss = game.settings.get(SYSTEM, "animateMisses");
  const sequence = new Sequence();
  addSound(sequence, item);
  for (const t of targets) {
    const target = (await fromUuid(t.tokenUuid))?.object;
    if (!target) continue;
    const miss = t.outcome === "miss";
    if (miss && !showMiss) continue;
    sequence.effect().file(file).atLocation(source).stretchTo(target).missed(miss);
  }
  return sequence;
}

async function castSequence({ actor, item, targets = [] }, kind) {
  const own = override(item);
  if (own.off) return null;
  const source = sourceToken(actor);
  if (!source) return null;
  const tokens = targets.filter(t => t?.document);
  const category = spellCategory(item?.name, tokens.length > 0, kind);
  const self = kind === "art" ? "artSelf" : "spellSelf";
  const file = resolveAnimation([own.file, ...ANIMATIONS[category], ...ANIMATIONS[tokens.length ? "spellTarget" : self]]);
  if (!file) return null;
  const sequence = new Sequence();
  addSound(sequence, item);
  // A casting flourish under the caster, then the effect itself.
  const flourish = resolveAnimation(ANIMATIONS[self]);
  if (flourish && flourish !== file) sequence.effect().file(flourish).atLocation(source).belowTokens().scaleToObject(1.6).fadeOut(400);
  if (!tokens.length || ON_TOKEN.has(category)) {
    for (const t of tokens.length ? tokens : [source]) sequence.effect().file(file).atLocation(t).scaleToObject(1.5);
  } else {
    for (const t of tokens) sequence.effect().file(file).atLocation(source).stretchTo(t);
  }
  return sequence;
}
