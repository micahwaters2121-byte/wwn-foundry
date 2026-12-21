/**
 * Name tables for the builder: RollTables flagged
 * flags.wwn-auto.nameTable = {culture, kind} with kind male, female or family,
 * from the world or any RollTable compendium (the Deluxe module ships them).
 */
const SYSTEM = "wwn-auto";

/** Group flagged tables by culture: [{culture, male, female, family}] with uuids. */
export function groupNameTables(entries) {
  const cultures = new Map();
  for (const { uuid, flag } of entries) {
    if (!flag?.culture || !["male", "female", "family"].includes(flag.kind)) continue;
    const c = cultures.get(flag.culture) ?? { culture: flag.culture };
    c[flag.kind] ??= uuid;
    cultures.set(flag.culture, c);
  }
  return [...cultures.values()].filter(c => c.male || c.female).sort((a, b) => a.culture.localeCompare(b.culture));
}

/** Which given-name table to roll for a choice of male, female or either. */
export function givenTableFor(culture, kind, random = Math.random) {
  if (kind === "male" || kind === "female") return culture[kind] ?? culture.male ?? culture.female;
  const both = [culture.male, culture.female].filter(Boolean);
  return both[Math.floor(random() * both.length)];
}

export async function gatherNameTables() {
  const entries = game.tables.map(t => ({ uuid: t.uuid, flag: t.getFlag(SYSTEM, "nameTable") }));
  for (const pack of game.packs) {
    if (pack.documentName !== "RollTable" || !pack.visible) continue;
    const index = await pack.getIndex({ fields: [`flags.${SYSTEM}.nameTable`] });
    for (const e of index) entries.push({ uuid: e.uuid, flag: e.flags?.[SYSTEM]?.nameTable });
  }
  return groupNameTables(entries);
}

async function drawText(uuid) {
  const table = uuid && await fromUuid(uuid);
  if (!table) return "";
  const { results } = await table.roll();
  const r = results[0];
  return r?.name || r?.description || r?.text || "";
}

/** Roll a full name: a given name, plus a family name where the culture has a list. */
export async function rollName(culture, kind) {
  const given = await drawText(givenTableFor(culture, kind));
  const family = culture.family ? await drawText(culture.family) : "";
  return [given, family].filter(Boolean).join(" ");
}
