/**
 * Exploration turns and light sources, with no Foundry dependency.
 */
export const TURN = 600;

/** Turns between wandering encounter checks, by how alert the site is; 0 means none. */
export const ALERTNESS = { 1: "alerted", 2: "organized", 3: "unorganized", 4: "sparse", 6: "abandoned", 0: "hidden" };

export const checkDue = (turn, interval) => interval > 0 && turn > 0 && turn % interval === 0;

/** Turns until the next check falls due, or null when there are none. */
export const turnsToCheck = (turn, interval) => (interval > 0 ? interval - (turn % interval) : null);

/** Burn times in seconds, and the light each source casts in feet. */
export const LIGHTS = {
  torch: { seconds: 6 * TURN, bright: 30, dim: 30, color: "#ff9a3c", animation: { type: "torch", speed: 3, intensity: 3 } },
  lantern: { seconds: 24 * TURN, bright: 30, dim: 30, color: "#ffc36b", animation: { type: "torch", speed: 1, intensity: 1 } },
  magic: { seconds: null, bright: 30, dim: 30, color: "#cfe3ff", animation: { type: "pulse", speed: 1, intensity: 1 } }
};

/**
 * Burn lights for a length of time. Winding the clock back gives time back,
 * up to a full light. Lights that never burn out have `remaining: null`.
 * @returns {{lights:object[], out:object[], low:object[]}} those still lit, those that went out, those entering their last turn
 */
export function burn(lights, seconds) {
  const kept = [];
  const out = [];
  const low = [];
  for (const light of lights) {
    if (light.remaining == null) { kept.push(light); continue; }
    const remaining = Math.min(light.max, light.remaining - seconds);
    if (remaining <= 0) { out.push(light); continue; }
    const next = { ...light, remaining };
    kept.push(next);
    if (remaining <= TURN && light.remaining > TURN) low.push(next);
  }
  return { lights: kept, out, low };
}

/** Whole or part turns of light left, rounded up. */
export const turnsLeft = seconds => (seconds == null ? null : Math.ceil(seconds / TURN));

/**
 * What a carried item offers as a light source, judged by its name:
 * "torch" (with how many the item holds), "lantern" (with any oil packed in), "oil", or null.
 */
export function lightKind(name) {
  const n = String(name ?? "").toLowerCase();
  const bundle = n.match(/(\d+)\s+torches/);
  if (bundle) return { kind: "torch", bundle: Number(bundle[1]) };
  if (/\btorch(es)?\b/.test(n)) return { kind: "torch", bundle: 1 };
  if (/\blantern\b/.test(n)) {
    // A lantern sold together with flasks of oil holds its own fuel.
    const flasks = n.match(/(\d+)[^,]*\boil\b/);
    return { kind: "lantern", bundle: flasks ? Number(flasks[1]) : Number(/\boil\b/.test(n)) };
  }
  if (/\boil\b/.test(n)) return { kind: "oil" };
  return null;
}
