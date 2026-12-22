/** Reaction roll rules, with no Foundry dependency. */

/** Result bands of the 2d6 reaction roll, worst first: the highest total each covers. */
const BANDS = [
  { id: "hostile", max: 2 },
  { id: "unfriendly", max: 5 },
  { id: "expected", max: 8 },
  { id: "friendly", max: 11 },
  { id: "helpful", max: Infinity }
];

/** Which band a reaction total falls in. */
export function reactionBand(total) {
  return BANDS.find(b => total <= b.max).id;
}

/** The greeter with the best Charisma modifier, or null if nobody would help the roll. */
export function bestGreeter(greeters) {
  const best = greeters.reduce((a, b) => (!a || b.mod > a.mod ? b : a), null);
  return best && best.mod >= 0 ? best : null;
}

/** "3 × Bandit, Wolf" from a list of names. */
export function groupLabel(names) {
  const counts = new Map();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts].map(([name, n]) => (n > 1 ? `${n} × ${name}` : name)).join(", ");
}
