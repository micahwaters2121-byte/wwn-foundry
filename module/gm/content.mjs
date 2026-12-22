/**
 * Finds the content the GM tools read: documents carrying a flags.wwn-auto
 * flag, in the world or in any compendium the user can see. The Deluxe module
 * ships them; anything homemade with the same flag works too.
 */
const SYSTEM = "wwn-auto";
const COLLECTIONS = { RollTable: "tables", Item: "items", Actor: "actors", JournalEntry: "journal" };

/**
 * Every document of a kind that has the flag.
 * @param {"RollTable"|"Item"|"Actor"|"JournalEntry"} documentName
 * @param {string} flag
 * @param {string[]} [fields]   further index fields, e.g. "system.hd"
 * @returns {Promise<{uuid:string, name:string, img:string, type:string, system:object, flag:object}[]>}
 */
export async function gatherFlagged(documentName, flag, fields = []) {
  const found = [];
  const add = (doc, value) => {
    if (value) found.push({ uuid: doc.uuid, name: doc.name, img: doc.img, type: doc.type, system: doc.system ?? {}, flag: value });
  };
  for (const doc of game[COLLECTIONS[documentName]]) add(doc, doc.getFlag(SYSTEM, flag));
  for (const pack of game.packs) {
    if (pack.documentName !== documentName || !pack.visible) continue;
    const index = await pack.getIndex({ fields: ["type", `flags.${SYSTEM}.${flag}`, ...fields] });
    for (const entry of index) add(entry, entry.flags?.[SYSTEM]?.[flag]);
  }
  return found;
}

/** Results drawn from a table, each different where the table allows it. */
export async function drawResults(uuid, count = 1) {
  const table = await fromUuid(uuid);
  if (!table) return [];
  const drawn = new Map();
  const wanted = Math.min(count, table.results.size);
  for (let tries = 0; drawn.size < wanted && tries < 50 * wanted; tries++) {
    const { results } = await table.roll();
    if (!results.length) break;
    for (const r of results) if (drawn.size < wanted) drawn.set(r.id, r);
  }
  return [...drawn.values()];
}

/** A table result's text. */
export function resultText(result) {
  return result?.name || result?.description || "";
}

/** Find or make a world folder. */
export async function ensureFolder(type, name) {
  return game.folders.find(f => f.type === type && f.name === name)
    ?? foundry.documents.Folder.implementation.create({ name, type });
}

/** Text safe to place in journal or chat HTML. */
export function escapeHtml(text) {
  return String(text ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
}

/** Every Item of a type, with the whole system data for the listed index fields. */
export async function gatherType(type, fields = []) {
  const found = game.items.filter(i => i.type === type)
    .map(i => ({ uuid: i.uuid, name: i.name, img: i.img, system: i.system, source: game.i18n.localize("WWN.Builder.world") }));
  for (const pack of game.packs) {
    if (pack.documentName !== "Item" || !pack.visible) continue;
    const index = await pack.getIndex({ fields: ["type", ...fields] });
    for (const e of index) if (e.type === type) found.push({ uuid: e.uuid, name: e.name, img: e.img, system: e.system ?? {}, source: pack.title });
  }
  return found.sort((a, b) => a.name.localeCompare(b.name));
}

/** A document's data ready to create a copy, remembering the compendium entry it came from. */
export async function copyData(uuid) {
  const doc = await fromUuid(uuid);
  if (!doc) return null;
  const data = doc.toObject();
  delete data._id;
  delete data.folder;
  foundry.utils.setProperty(data, "_stats.compendiumSource", doc.uuid);
  return data;
}
