import { isLeadGM } from "../lead-window.mjs";
/**
 * Ripper's Splatter reads hit points and creature type from paths in its own
 * world settings, which default to 5e-style paths. This points them at ours,
 * once, without overwriting paths a GM has changed.
 */
const SYSTEM = "wwn-auto";

/** Splatter's setting -> [its stock default, our path]. */
export const SPLATTER_PATHS = {
  currentHp: ["attributes.hp.value", "hp.value"],
  maxHp: ["attributes.hp.max", "hp.max"],
  creatureType: ["", "creatureType"],
  useWounds: [false, false]
};

/** The settings to change: only those still at Splatter's stock default. */
export function splatterUpdates(current) {
  const out = {};
  for (const [key, [stock, ours]] of Object.entries(SPLATTER_PATHS)) {
    const value = current[key];
    if (value === ours) continue;
    if (value === undefined || value === null || value === stock) out[key] = ours;
  }
  return out;
}

const RSA_ID = "ripper-system-abstraction";

/** RSA config paths for this system (RSA stores them without the "system." prefix). */
export const RSA_PATHS = {
  health: { current: { source: "path", path: "hp.value" }, maximum: { source: "path", path: "hp.max" } },
  actor: { type: { source: "path", path: "creatureType" } }
};

/** Fill in RSA paths the GM hasn't set, keeping everything else in its config. */
export function rsaConfigUpdate(config = {}) {
  const next = structuredClone(config);
  next.paths ??= {};
  let changed = false;
  for (const [section, keys] of Object.entries(RSA_PATHS)) {
    next.paths[section] ??= {};
    for (const [key, value] of Object.entries(keys)) {
      if (next.paths[section][key]?.path) continue;
      next.paths[section][key] = { ...value };
      changed = true;
    }
  }
  return changed ? next : null;
}

async function configureRsa() {
  try {
    const api = game.modules.get(RSA_ID).API;
    await api?.ready;
    const update = rsaConfigUpdate(api?.config?.get?.() ?? {});
    if (update) await api.config.set(update);
  } catch (err) {
    console.warn("wwn-auto | could not configure Ripper System Abstraction for Splatter", err);
  }
}

export function registerSplatter() {
  game.settings.register(SYSTEM, "splatterSetup", {
    name: "WWN.Settings.splatter.name",
    hint: "WWN.Settings.splatter.hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: true
  });

  Hooks.once("ready", async () => {
    if (!game.modules.get("splatter")?.active || !isLeadGM()) return;
    if (!game.settings.get(SYSTEM, "splatterSetup")) return;
    // Current Splatter reads health through Ripper System Abstraction when it is installed.
    if (game.modules.get(RSA_ID)?.active) {
      await configureRsa();
      return;
    }
    const current = {};
    for (const key of Object.keys(SPLATTER_PATHS)) {
      if (!game.settings.settings.has(`splatter.${key}`)) return;
      current[key] = game.settings.get("splatter", key);
    }
    for (const [key, value] of Object.entries(splatterUpdates(current))) {
      await game.settings.set("splatter", key, value);
    }
  });
}
