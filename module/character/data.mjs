/** Saved data for projects, hirelings and the journal, added to the character's data model. */
import { int, num, str } from "../data/fields.mjs";

export const PROJECT_KINDS = ["mundane", "magic", "modification", "learn", "research", "alchemy", "custom"];
export const PROJECT_STATES = ["active", "paused", "failed", "done", "lost"];
export const ATTITUDES = ["ally", "friendly", "neutral", "wary", "hostile"];
export const QUEST_STATES = ["open", "done", "failed"];
export const LOYALTIES = ["devoted", "loyal", "steady", "wavering", "disloyal"];
export const SHARES = ["none", "half", "full"];

export function characterToolsSchema() {
  const { ArrayField, BooleanField, HTMLField, ObjectField, SchemaField, StringField } = foundry.data.fields;
  const pick = (choices, initial) => new StringField({ required: true, blank: false, choices, initial });
  const flag = (initial = false) => new BooleanField({ initial });
  return {
    projects: new ArrayField(new SchemaField({
      id: str(), name: str(), img: str("icons/svg/upgrade.svg"),
      kind: pick(PROJECT_KINDS, "custom"),
      state: pick(PROJECT_STATES, "active"),
      daysDone: num(0, { min: 0 }), daysNeeded: num(1, { min: 0 }), baseDays: num(1, { min: 0 }),
      cost: num(0, { min: 0 }),
      difficulty: int(0, { min: 0 }), bonus: int(0), retryBonus: int(0),
      skill: str("Craft"), attributes: new ArrayField(str()),
      // Parts fetched on an adventure: components for magic items, salvage for modifications.
      needsParts: flag(), hasParts: flag(), salvage: int(0, { min: 0 }),
      flaws: new ArrayField(str()),
      // What the project makes; differs by kind.
      data: new ObjectField()
    })),
    hirelings: new ArrayField(new SchemaField({
      id: str(), name: str(), role: str(), img: str("icons/svg/mystery-man.svg"), actorUuid: str(),
      henchman: flag(), active: flag(true),
      wage: num(0, { min: 0 }), period: pick(["day", "week", "month"], "day"), lodging: flag(),
      share: pick(SHARES, "none"), unpaidDays: num(0),
      morale: int(8, { min: 2, max: 12 }), loyalty: pick(LOYALTIES, "steady"),
      // What moved their loyalty, newest last: [{text, when}] (when = world time).
      loyaltyLog: new ArrayField(new SchemaField({ text: str(), when: num(0) })),
      notes: str()
    })),
    journal: new SchemaField({
      notes: new HTMLField({ required: true, blank: true }),
      contacts: new ArrayField(new SchemaField({
        id: str(), name: str(), place: str(), attitude: pick(ATTITUDES, "neutral"), notes: str()
      })),
      quests: new ArrayField(new SchemaField({
        id: str(), name: str(), giver: str(), state: pick(QUEST_STATES, "open"), notes: str()
      }))
    })
  };
}

/** The stored list at a path such as "journal.contacts", as plain data. */
export function getList(actor, path) {
  return foundry.utils.deepClone(foundry.utils.getProperty(actor.system._source ?? actor.system, path) ?? []);
}

export function setList(actor, path, list) {
  return actor.update({ [`system.${path}`]: list });
}

export function addEntry(actor, path, entry) {
  return setList(actor, path, [...getList(actor, path), { id: foundry.utils.randomID(), ...entry }]);
}

export function updateEntry(actor, path, id, patch) {
  return setList(actor, path, getList(actor, path).map(e => e.id === id ? { ...e, ...patch } : e));
}

export function removeEntry(actor, path, id) {
  return setList(actor, path, getList(actor, path).filter(e => e.id !== id));
}
