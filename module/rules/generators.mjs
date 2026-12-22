/**
 * Generator logic with no Foundry calls: grouping flagged tables, writing up
 * results, treasure sums and the NPC stat line.
 */

/** The kinds the Generators tab offers. Monster and treasure tables feed the other tabs. */
export const SANDBOX_KINDS = ["ruin", "court", "settlement", "npc", "iterum"];
export const TAG_PARTS = ["enemies", "friends", "complications", "things", "places"];

const order = (a, b) => ((a.flag.order ?? 0) - (b.flag.order ?? 0)) || String(a.flag.label ?? a.name).localeCompare(String(b.flag.label ?? b.name));

/** Variants of a kind, such as each type of court, in alphabetical order. */
export function variantsOf(tables, kind) {
  return [...new Set(tables.filter(t => t.flag.kind === kind).flatMap(t => t.flag.variant || t.flag.variants || []))].sort();
}

/**
 * The tables to roll for a kind and variant: that variant's own, plus the
 * shared ones. A table listing `variants` is shared by those alone.
 */
export function tablesFor(tables, kind, variant = "") {
  return tables.filter(({ flag }) => flag.kind === kind
    && (!flag.variant || flag.variant === variant)
    && (!flag.variants?.length || flag.variants.includes(variant))).sort(order);
}

/**
 * Join paired sections (a figure and their source of power) into one, keeping
 * the place of the first.
 * @param {{label:string, pair?:string, results:{text:string}[]}[]} sections
 */
export function mergePairs(sections) {
  const out = [];
  const pairs = new Map();
  for (const s of sections) {
    const group = s.pair && pairs.get(s.pair);
    if (group) group.columns.push(s);
    else {
      const entry = { ...s, columns: [s] };
      if (s.pair) pairs.set(s.pair, entry);
      out.push(entry);
    }
  }
  return out;
}

/** Journal HTML for generated sections. `escape` makes table text safe. */
export function sectionsHtml(sections, { escape, tagLabel }) {
  return mergePairs(sections).map(s => {
    if (s.columns.length > 1) {
      const rows = Math.max(...s.columns.map(c => c.results.length));
      const body = Array.from({ length: rows }, (_, i) =>
        `<tr>${s.columns.map(c => `<td>${escape(c.results[i]?.text ?? "")}</td>`).join("")}</tr>`).join("");
      return `<table><thead><tr>${s.columns.map(c => `<th>${escape(c.label)}</th>`).join("")}</tr></thead><tbody>${body}</tbody></table>`;
    }
    if (s.results.some(r => r.tag)) {
      return s.results.map(r => {
        const parts = TAG_PARTS.filter(p => r.tag?.[p]?.length)
          .map(p => `<li><strong>${escape(tagLabel(p))}:</strong> ${escape(r.tag[p].join("; "))}</li>`).join("");
        const text = r.description ? `<p>${escape(r.description)}</p>` : "";
        return `<h3>${escape(r.text)}</h3>${text}${parts ? `<ul>${parts}</ul>` : ""}`;
      }).join("");
    }
    if (s.results.length === 1) return `<p><strong>${escape(s.label)}</strong> ${escape(s.results[0].text)}</p>`;
    return `<p><strong>${escape(s.label)}</strong></p><ul>${s.results.map(r => `<li>${escape(r.text)}</li>`).join("")}</ul>`;
  }).join("\n");
}

/** Pick one entry by weight. `random` returns 0 up to 1. */
export function weightedPick(entries, random = Math.random) {
  const weight = e => Math.max(0, e.flag?.weight ?? 1);
  const total = entries.reduce((sum, e) => sum + weight(e), 0);
  if (!total) return null;
  let at = random() * total;
  for (const e of entries) {
    at -= weight(e);
    if (at < 0) return e;
  }
  return entries.at(-1);
}

/**
 * Split a trove's silver value between loose coin and a number of valuables.
 * Parts always add back up to the total.
 */
export function splitValue(total, share, count, random = Math.random) {
  const valuables = count > 0 ? Math.round(total * share) : 0;
  if (!valuables) return { coin: total, values: [] };
  const n = Math.min(count, valuables);
  const weights = Array.from({ length: n }, () => 0.5 + random());
  const sum = weights.reduce((a, b) => a + b, 0);
  const values = weights.map(w => Math.max(1, Math.floor(valuables * w / sum)));
  const used = values.reduce((a, b) => a + b, 0);
  return { coin: total - used, values };
}

/** Save target for a creature: 15 less half its Hit Dice, rounded down; never better than 2. */
export function npcSave(hd) {
  return Math.max(2, 15 - Math.floor(hd / 2));
}

/** Change a stat line's Hit Dice: its attack bonus moves by the same amount, and the save follows. */
export function scaleHitDice(stat, hd) {
  const next = Math.max(0.5, hd);
  const attackBonus = Math.max(0, stat.attackBonus + Math.trunc(next) - Math.trunc(stat.hd));
  return { ...stat, hd: next, attackBonus, save: npcSave(next) };
}

/** Hit point roll for a creature; half a Hit Die is 1d4. */
export function npcHpFormula(hd) {
  return hd < 1 ? "1d4" : `${Math.floor(hd)}d8`;
}

/** Average hit points, for a quick stat line without rolling. */
export function npcAverageHp(hd) {
  return hd < 1 ? 2 : Math.floor(Math.floor(hd) * 4.5);
}
