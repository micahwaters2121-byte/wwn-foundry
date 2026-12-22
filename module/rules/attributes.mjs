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
 */
export function resolveModifierEntries(entries = [], choices = []) {
  const all = ["str", "dex", "con", "int", "wis", "cha"];
  const out = [];
  entries.forEach((e, i) => {
    const options = modifierOptions(e.options, all);
    let attribute = choices[i] ?? "";
    if (!attribute && options.length === 1 && !e.optional) attribute = options[0];
    if (!options.includes(attribute)) return;
    out.push({ attribute, value: Number(e.value) || 0, limit: e.limit ?? null });
  });
  return out;
}

/** "dex, int" → ["dex", "int"]; "any" → all six. */
export function modifierOptions(text, all = ["str", "dex", "con", "int", "wis", "cha"]) {
  const t = String(text ?? "").trim().toLowerCase();
  if (!t || t === "any") return all;
  return t.split(/[,\s]+/).filter(a => all.includes(a));
}
