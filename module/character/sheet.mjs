/** The Downtime and Journal tabs and tool buttons added to the character sheet. */
import { addEntry, getList, removeEntry, updateEntry } from "./data.mjs";
import { WwnCrafting } from "./crafting-app.mjs";
import { openDiceStyle, hasPolyhedron } from "./dice.mjs";
import { changeLoyalty, hireDialog, hirelingContext, hirelingMorale, payHireling } from "./hirelings.mjs";
import { journalContext } from "./journal.mjs";
import { finishProject, projectContext, pushReaction, restartProject, takeFlaw, workOn } from "./projects.mjs";
import { WwnSpellBook } from "./spellbook-app.mjs";
import { exportCharacter, importCharacter } from "./transfer.mjs";

const T = "systems/wwn-auto/templates/character";
const entryId = target => target.closest("[data-entry]")?.dataset.entry;

async function confirmRemove(actor, path, target) {
  const id = entryId(target);
  const entry = getList(actor, path).find(e => e.id === id);
  if (!entry) return null;
  // An untouched row goes without asking.
  const blank = !entry.name && !entry.notes;
  const name = foundry.utils.escapeHTML(entry.name || "");
  const ok = blank || await foundry.applications.api.DialogV2.confirm({
    window: { title: game.i18n.format("WWN.Item.deleteTitle", { name: entry.name }) },
    content: `<div class="wwn-auto wwn-dialog"><p>${game.i18n.format("WWN.Item.deleteConfirm", { name })}</p></div>`
  });
  return ok ? removeEntry(actor, path, id) : null;
}

/** Sheet actions; Foundry calls each with the sheet as `this`. */
export const TOOL_ACTIONS = {
  openSpellBook() { return WwnSpellBook.open(this.document); },
  openCrafting() { return new WwnCrafting(this.document).render({ force: true }); },
  diceStyle() { return openDiceStyle(this); },
  exportCharacter() { return exportCharacter(this.document); },
  importCharacter() { return importCharacter(this.document); },
  workProject(event, target) { return workOn(this.document, entryId(target), Number(target.dataset.days)); },
  finishProject(event, target) { return finishProject(this.document, entryId(target)); },
  pushProject(event, target) { return pushReaction(this.document, entryId(target)); },
  flawProject(event, target) { return takeFlaw(this.document, entryId(target)); },
  restartProject(event, target) { return restartProject(this.document, entryId(target)); },
  removeProject(event, target) { return confirmRemove(this.document, "projects", target); },
  pauseProject(event, target) {
    const id = entryId(target);
    const paused = getList(this.document, "projects").find(p => p.id === id)?.state === "paused";
    return updateEntry(this.document, "projects", id, { state: paused ? "active" : "paused" });
  },
  toggleParts(event, target) {
    const id = entryId(target);
    const has = getList(this.document, "projects").find(p => p.id === id)?.hasParts;
    return updateEntry(this.document, "projects", id, { hasParts: !has });
  },
  hire() { return hireDialog(this.document); },
  editHireling(event, target) { return hireDialog(this.document, getList(this.document, "hirelings").find(h => h.id === entryId(target))); },
  payHireling(event, target) { return payHireling(this.document, entryId(target)); },
  hirelingMorale(event, target) { return hirelingMorale(this.document, entryId(target)); },
  loyaltyStep(event, target) { return changeLoyalty(this.document, entryId(target), Number(target.dataset.step)); },
  rehire(event, target) { return updateEntry(this.document, "hirelings", entryId(target), { active: true }); },
  removeHireling(event, target) { return confirmRemove(this.document, "hirelings", target); },
  async openHireling(event, target) {
    const uuid = getList(this.document, "hirelings").find(h => h.id === entryId(target))?.actorUuid;
    const npc = uuid && await fromUuid(uuid);
    if (npc?.testUserPermission(game.user, "LIMITED")) return npc.sheet.render(true);
    return ui.notifications.warn(game.i18n.localize("WWN.Hire.noSheet"));
  },
  addEntry(event, target) { return addEntry(this.document, target.dataset.path, {}); },
  removeEntry(event, target) { return confirmRemove(this.document, target.dataset.path, target); }
};

export const TOOL_PARTS = {
  downtime: { template: `${T}/downtime-tab.hbs`, scrollable: [""] },
  journal: { template: `${T}/journal-tab.hbs`, scrollable: [""] }
};

export const TOOL_TABS = [
  { id: "downtime", icon: "fa-solid fa-hammer" },
  { id: "journal", icon: "fa-solid fa-book" }
];

export const TOOL_CONTROLS = [
  { icon: "fa-solid fa-file-export", label: "WWN.Transfer.export", action: "exportCharacter", ownership: "OWNER" },
  { icon: "fa-solid fa-file-import", label: "WWN.Transfer.importHere", action: "importCharacter", ownership: "OWNER" }
];

export async function toolContext(sheet) {
  const actor = sheet.document;
  return {
    projects: projectContext(actor),
    ...hirelingContext(actor),
    journal: journalContext(actor),
    enrichedJournal: await sheet._enrich(actor.system.journal?.notes),
    hasPolyhedron: hasPolyhedron(),
    knownSpells: actor.items.filter(i => i.type === "spell").length
  };
}
