/**
 * Animation bridge: plays JB2A (or any Sequencer database) effects for WWN
 * attacks, spells and arts. Needs the Sequencer module; does nothing without it.
 */
import { ANIMATIONS, ON_TOKEN, isFilePath, spellCategory, weaponCategory } from "./catalog.mjs";
import { CREATURE_WORDS, MAGIC_WORDS, SEARCH_WORDS, SOUND_EXCLUDE, bestMatch, isSoundEntry } from "./discovery.mjs";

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

  game.settings.register(SYSTEM, "animationPack", {
    name: "WWN.Settings.animationPack.name",
    hint: "WWN.Settings.animationPack.hint",
    scope: "world",
    config: true,
    type: String,
    choices: { jb2a: "WWN.Settings.animationPack.jb2a", other: "WWN.Settings.animationPack.other" },
    default: "jb2a"
  });
  game.settings.register(SYSTEM, "animationSounds", {
    name: "WWN.Settings.animationSounds.name",
    hint: "WWN.Settings.animationSounds.hint",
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

let indexCache = null;

/** Weapon categories: their sounds and effects shouldn't come from spell entries. */
const MUNDANE = new Set(["sword", "greatsword", "dagger", "rapier", "scimitar", "axe", "greataxe", "mace", "hammer", "maul",
  "club", "staff", "spear", "flail", "unarmed", "natural", "melee", "bow", "crossbow", "thrown", "sling", "ranged"]);

/** A playable file for a database entry: ranged entries hold one file per distance. */
function firstFile(file) {
  if (!file) return "";
  if (typeof file === "string") return file;
  if (Array.isArray(file)) return firstFile(file[0]);
  if (typeof file === "object") return firstFile(Object.values(file)[0]);
  return "";
}

/** Every registered Sequencer path, split into visual effects and sounds. Built once. */
export function databaseIndex() {
  if (indexCache) return indexCache;
  const db = globalThis.Sequencer?.Database;
  const effects = [];
  const sounds = [];
  // Each entry is { path, file, isAudio }; ranged effects end in a distance ("05ft")
  // that Sequencer picks by itself, so that part is dropped.
  const seen = new Set();
  const files = new Map();
  for (const entry of db?.publicFlattenedEntriesAdvanced ?? []) {
    const path = String(entry.path ?? "").split(/\.\d+ft\b/)[0];
    if (!path || seen.has(path)) continue;
    seen.add(path);
    files.set(path, firstFile(entry.file));
    (entry.isAudio || isSoundEntry(entry.file) ? sounds : effects).push(path);
  }
  indexCache = { effects, sounds, files };
  return indexCache;
}

/** An effect for a category: JB2A's list, and other packs (BLFX and the rest) found by name. */
function effectFor(category, ownFile) {
  const jb2a = () => resolveAnimation(ANIMATIONS[category] ?? []);
  const other = () => {
    const others = databaseIndex().effects.filter(p => !p.toLowerCase().startsWith("jb2a"));
    return bestMatch(others, SEARCH_WORDS[category] ?? [], [], MUNDANE.has(category) ? MAGIC_WORDS : []);
  };
  if (ownFile) return resolveAnimation([ownFile]);
  const preferOther = game.settings.get(SYSTEM, "animationPack") === "other";
  return preferOther ? (other() ?? jb2a()) : (jb2a() ?? other());
}

/** A sound for a category, PSFX first, unless the item names its own. */
function soundFor(category, item) {
  const own = override(item).sound;
  if (own) return own;
  if (!game.settings.get(SYSTEM, "animationSounds")) return null;
  const sounds = databaseIndex().sounds;
  const wanted = SEARCH_WORDS[category] ?? [];
  const exclude = [...SOUND_EXCLUDE, ...(MUNDANE.has(category) ? MAGIC_WORDS : []),
    ...(MUNDANE.has(category) && category !== "natural" ? CREATURE_WORDS : [])];
  return bestMatch(sounds, wanted, ["psfx"], exclude) ?? bestMatch(sounds, wanted, [], exclude);
}

function sourceToken(actor) {
  const speaker = ChatMessage.getSpeaker({ actor });
  return canvas.tokens?.get(speaker.token) ?? actor?.getActiveTokens?.()[0] ?? null;
}

function addSound(sequence, sound) {
  if (sound) sequence.sound().file(sound);
}

async function attackSequence({ actor, item, melee, targets }) {
  const own = override(item);
  if (own.off) return null;
  const source = sourceToken(actor);
  if (!source || !targets?.length) return null;
  const category = weaponCategory(item ? { name: item.name, skill: item.system?.skill } : null, melee);
  const file = effectFor(category, own.file) ?? effectFor(melee ? "melee" : "ranged");
  if (!file) return null;
  const showMiss = game.settings.get(SYSTEM, "animateMisses");
  const sequence = new Sequence();
  addSound(sequence, soundFor(category, item));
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
  const file = effectFor(category, own.file) ?? effectFor(tokens.length ? "spellTarget" : self);
  if (!file) return null;
  const sequence = new Sequence();
  addSound(sequence, soundFor(category, item));
  // A casting flourish under the caster, then the effect itself.
  const flourish = effectFor(self);
  if (flourish && flourish !== file) sequence.effect().file(flourish).atLocation(source).belowTokens().scaleToObject(1.6).fadeOut(400);
  if (!tokens.length || ON_TOKEN.has(category)) {
    for (const t of tokens.length ? tokens : [source]) sequence.effect().file(file).atLocation(t).scaleToObject(1.5);
  } else {
    for (const t of tokens) sequence.effect().file(file).atLocation(source).stretchTo(t);
  }
  return sequence;
}
