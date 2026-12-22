/** Lists on the sheet edited in place: contacts, quests and anything else with an id. */
import { ATTITUDES, getList, QUEST_STATES, updateEntry } from "./data.mjs";

/**
 * Save an input marked data-field inside a row marked data-entry and data-list
 * as soon as it changes, without submitting the whole sheet.
 */
export function bindLists(sheet) {
  for (const input of sheet.element.querySelectorAll("[data-list] [data-field]")) {
    input.addEventListener("change", event => {
      event.stopPropagation();
      const path = input.closest("[data-list]").dataset.list;
      const id = input.closest("[data-entry]").dataset.entry;
      const value = input.type === "checkbox" ? input.checked : input.value;
      updateEntry(sheet.document, path, id, { [input.dataset.field]: value });
    });
  }
}

export function journalContext(actor) {
  const quests = getList(actor, "journal.quests");
  return {
    contacts: getList(actor, "journal.contacts"),
    // Open quests first; the order inside each group stays as entered.
    quests: QUEST_STATES.flatMap(state => quests.filter(q => q.state === state)),
    attitudes: Object.fromEntries(ATTITUDES.map(a => [a, `WWN.JournalAttitude.${a}`])),
    questStates: Object.fromEntries(QUEST_STATES.map(s => [s, `WWN.JournalQuest.${s}`]))
  };
}
