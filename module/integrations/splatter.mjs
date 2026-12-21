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
    if (!game.modules.get("splatter")?.active || !game.user.isActiveGM) return;
    if (!game.settings.get(SYSTEM, "splatterSetup")) return;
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
