/** Rolls the flagged generator tables and writes the results into the world. */
import { SANDBOX_KINDS, sectionsHtml, tablesFor, variantsOf } from "../rules/generators.mjs";
import { drawResults, ensureFolder, escapeHtml, gatherFlagged, resultText } from "./content.mjs";
import { gatherNameTables, rollName } from "../builder/names.mjs";

const SYSTEM = "wwn-auto";

export const gatherGenerators = () => gatherFlagged("RollTable", "generator");
export { gatherNameTables, rollName };

export function generatorChoices(tables) {
  return SANDBOX_KINDS.map(kind => ({
    kind, variants: variantsOf(tables, kind), available: tables.some(t => t.flag.kind === kind)
  }));
}

/** Roll one table into a section of the write-up. */
export async function rollSection(table) {
  const results = await drawResults(table.uuid, table.flag.rolls ?? 1);
  return {
    uuid: table.uuid, flag: table.flag, label: table.flag.label ?? table.name, pair: table.flag.pair ?? null,
    results: results.map(r => {
      const tag = r.flags?.[SYSTEM]?.tag ?? null;
      return { text: resultText(r), tag, description: tag && r.name ? plainText(r.description) : "" };
    })
  };
}

const plainText = html => {
  const el = document.createElement("template");
  el.innerHTML = html ?? "";
  return el.content.textContent.trim();
};

/** Roll every table for a kind and variant. */
export async function generate(tables, kind, variant) {
  const sections = [];
  for (const t of tablesFor(tables, kind, variant)) {
    const section = await rollSection(t);
    if (section.results.length) sections.push(section);
  }
  return sections;
}

export const writeUp = sections => sectionsHtml(sections, {
  escape: escapeHtml, tagLabel: part => game.i18n.localize(`WWN.GM.tag.${part}`)
});

/** Save a write-up as a journal entry in a folder for its kind. */
export async function saveJournal(kind, name, sections) {
  const folder = await ensureFolder("JournalEntry", game.i18n.localize(`WWN.GM.folder.${kind}`));
  return foundry.documents.JournalEntry.implementation.create({
    name, folder: folder.id,
    pages: [{ name, type: "text", text: { content: writeUp(sections), format: 1 } }]
  });
}
