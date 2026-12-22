/**
 * Book tables the tools can use when the Deluxe module is on: RollTables flagged
 * flags.wwn-auto.toolTable ("spellFlaw", "itemFlaw", "instinct") and the hireling
 * price list. Without them the tools still roll and name the book page.
 */
const SYSTEM = "wwn-auto";

async function flaggedTables(flag) {
  const found = game.tables.map(t => ({ uuid: t.uuid, flags: t.flags?.[SYSTEM] ?? {} }));
  for (const pack of game.packs) {
    if (pack.documentName !== "RollTable") continue;
    const index = await pack.getIndex({ fields: [`flags.${SYSTEM}`] });
    for (const e of index) found.push({ uuid: e.uuid, flags: e.flags?.[SYSTEM] ?? {} });
  }
  return found.filter(t => t.flags[flag]);
}

/** Roll the table for a tool; null when no module provides it. */
export async function rollToolTable(kind, { instinctKind = null } = {}) {
  const tables = (await flaggedTables("toolTable")).filter(t => t.flags.toolTable === kind);
  const pick = instinctKind ? tables.find(t => t.flags.instinctKind === instinctKind) : tables[0];
  const table = pick && await fromUuid(pick.uuid);
  if (!table) return null;
  const { roll, results } = await table.roll();
  const r = results[0];
  return { total: roll.total, text: r?.description || r?.name || r?.text || "", flags: r?.flags?.[SYSTEM] ?? {} };
}

/** Hirelings for hire: [{name, wage, period, skill, note}], or an empty list. */
export async function hirelingOffers() {
  const lists = (await flaggedTables("hirelings")).map(t => t.flags.hirelings);
  return lists.flatMap(l => Array.isArray(l) ? l : Object.values(l ?? {}))
    .filter(o => o?.name).sort((a, b) => a.name.localeCompare(b.name));
}
