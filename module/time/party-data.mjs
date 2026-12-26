import { choice, int, num, str } from "../data/fields.mjs";
import { ACTIVITIES, CARRIERS, TERRAINS, TRAVEL_HOURS } from "../rules/travel.mjs";

const { ArrayField, BooleanField, HTMLField, SchemaField } = foundry.data.fields;
const labels = (keys, prefix) => Object.fromEntries(keys.map(k => [k, `${prefix}.${k}`]));

export const TERRAIN_LABELS = labels(Object.keys(TERRAINS), "WWN.Terrain");
export const ACTIVITY_LABELS = labels(ACTIVITIES, "WWN.Travel.activity");
export const FOUL_LABELS = labels(["auto", "yes", "no"], "WWN.Travel.foul");
export const FORAGE_LABELS = labels(["food", "water", "fuel"], "WWN.Supply");
export const RESOURCE_LABELS = labels(["auto", "free", "carried"], "WWN.Travel.resources");

/** Data model for the party: who is in it, what they carry between them, and the journey. */
export class PartyData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      members: new ArrayField(new SchemaField({
        uuid: str(),
        // Days gone without food and water.
        food: int(0, { min: 0 }),
        water: int(0, { min: 0 })
      })),
      followers: int(0, { min: 0 }),
      supplies: new SchemaField({
        food: int(0, { min: 0 }), water: int(0, { min: 0 }), fuel: int(0, { min: 0 }), fodder: int(0, { min: 0 }),
        fresh: new ArrayField(new SchemaField({ units: int(1, { min: 0 }), days: int(3, { min: 0 }) }))
      }),
      carriers: new SchemaField(Object.fromEntries(Object.keys(CARRIERS).map(k => [k, int(0, { min: 0 })]))),
      travel: new SchemaField({
        region: str(),
        terrain: choice(TERRAIN_LABELS, "plains"),
        road: new BooleanField({ initial: false }),
        foul: choice(FOUL_LABELS, "auto"),
        deepSnow: new BooleanField({ initial: false }),
        resources: choice(RESOURCE_LABELS, "auto"),
        shelter: new BooleanField({ initial: true }),
        native: new BooleanField({ initial: false }),
        activity: choice(ACTIVITY_LABELS, "travel"),
        forageInto: choice(FORAGE_LABELS, "food"),
        hours: num(TRAVEL_HOURS, { min: 1 }),
        destination: str(),
        distance: num(0, { min: 0 }),
        miles: num(0, { min: 0 }),
        scouted: num(0, { min: 0 }),
        // Days running spent foraging here, and whether today is one.
        streak: int(0, { min: 0 }),
        foraged: new BooleanField({ initial: false }),
        // Progress through the current day and night.
        used: num(0, { min: 0 }),
        dayChecked: new BooleanField({ initial: false }),
        nightChecked: new BooleanField({ initial: false })
      }),
      notes: new HTMLField({ required: true, blank: true })
    };
  }

  /** The member actors that still exist, with their privation. */
  get people() {
    return this.members.map((m, index) => ({ ...m, index, actor: fromUuidSync(m.uuid) })).filter(m => m.actor);
  }
}
