/**
 * Pure rules helpers with no Foundry dependency, so they can be unit tested.
 */

/**
 * Attribute modifier for a 3–18 attribute score.
 * 3 → -2, 4–7 → -1, 8–13 → 0, 14–17 → +1, 18 → +2.
 * @param {number} score
 * @returns {number}
 */
export function attributeModifier(score) {
  if (!Number.isFinite(score)) throw new TypeError("score must be a number");
  if (score <= 3) return -2;
  if (score <= 7) return -1;
  if (score <= 13) return 0;
  if (score <= 17) return 1;
  return 2;
}

/**
 * Apply origin-focus modifier changes (book p.311: "Your Dexterity modifier
 * increases by +1, up to a +2 maximum"). Each change has an attribute, a value,
 * and an optional limit: a ceiling for increases, a floor for decreases. A
 * change never pushes a modifier past its limit, but never undoes one either.
 * @param {Record<string, number>} mods
 * @param {Array<{attribute:string, value:number, limit?:number|null}>} changes
 */
export function applyModifierChanges(mods, changes = []) {
  const out = { ...mods };
  for (const { attribute, value, limit } of changes) {
    if (!(attribute in out) || !value) continue;
    let next = out[attribute] + value;
    if (limit != null && Number.isFinite(limit)) {
      if (value > 0) next = Math.max(out[attribute], Math.min(next, limit));
      else next = Math.min(out[attribute], Math.max(next, limit));
    }
    out[attribute] = next;
  }
  return out;
}

/**
 * Which attribute each focus modifier entry lands on: the only option, or the
 * owner's pick. Entries with no pick yet (or an optional one left off) are skipped.
 * @param {Array<{options:string, value:number, limit?:number|null, optional?:boolean}>} entries
 * @param {string[]} choices one pick per entry ("" for none)
 * @param {number} level the focus's level: entries can start at level 2
 */
export function resolveModifierEntries(entries = [], choices = [], level = 1) {
  const out = [];
  entries.forEach((e, i) => {
    if (e.raiseTo || (e.minLevel ?? 1) > level) return;
    const attribute = pickedAttribute(e, choices[i]);
    if (!attribute) return;
    out.push({ attribute, value: Number(e.value) || 0, limit: e.limit ?? null });
  });
  return out;
}

function pickedAttribute(entry, choice = "") {
  const options = modifierOptions(entry.options);
  const attribute = choice || (options.length === 1 && !entry.optional ? options[0] : "");
  return options.includes(attribute) ? attribute : "";
}

/**
 * Raise attribute scores for focus entries with raiseTo ("raise it to 14"),
 * applied once when the focus is taken. A score already there goes to raiseHigh
 * when the entry has one.
 * @returns {Record<string, number>} the new scores
 */
export function raiseScores(scores, entries = [], choices = []) {
  const out = { ...scores };
  entries.forEach((e, i) => {
    const attribute = e.raiseTo ? pickedAttribute(e, choices[i]) : "";
    if (!attribute || !(attribute in out)) return;
    out[attribute] = Math.max(out[attribute], out[attribute] >= e.raiseTo ? (e.raiseHigh || 0) : e.raiseTo);
  });
  return out;
}

/** "dex, int" → ["dex", "int"]; "any" → all six. */
export function modifierOptions(text, all = ["str", "dex", "con", "int", "wis", "cha"]) {
  const t = String(text ?? "").trim().toLowerCase();
  if (!t || t === "any") return all;
  return t.split(/[,\s]+/).filter(a => all.includes(a));
}
