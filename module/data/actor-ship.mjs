import { choice, int, num, str } from "./fields.mjs";
import { CREW, OFFICES, PROPULSION, RANGES, SIZES, SUPPLIES, crewStrength, fitOut, personStrength } from "../rules/ships.mjs";

const { ArrayField, BooleanField, HTMLField, SchemaField } = foundry.data.fields;
const labels = (keys, prefix) => Object.fromEntries(keys.map(k => [k, `${prefix}.${k}`]));

export const SIZE_LABELS = labels(SIZES, "WWN.Ship.size");
export const RANGE_LABELS = labels(RANGES, "WWN.Ship.range");
export const PROPULSION_LABELS = labels(PROPULSION, "WWN.Ship.propulsion");

/** Data model for a ship: hull, crew, hold, voyage, and the sea fight it is in. */
export class ShipData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      hp: new SchemaField({ value: int(10, { min: 0 }) }),
      hull: new SchemaField({
        type: str(), size: choice(SIZE_LABELS, "small"), propulsion: choice(PROPULSION_LABELS, "sail"),
        hp: int(10, { min: 1 }), ac: int(15), grace: int(0), miles: int(100, { min: 0 }), oarMiles: int(60, { min: 0 }),
        cargo: num(20, { min: 0 }), weapons: num(5, { min: 0 }), price: num(0, { min: 0 }),
        crewMin: int(1, { min: 0 }), crewMax: int(20, { min: 0 }), rowers: int(0, { min: 0 })
      }),
      // The skill, aim and nerve of the crew where no officer or weapon says otherwise.
      skill: int(1), hitBonus: int(1), morale: int(8, { min: 2, max: 12 }),
      // A ship the GM runs gets a set number of Command Points each round.
      npc: new BooleanField({ initial: false }),
      commandPoints: int(4),
      crew: new SchemaField({
        ...Object.fromEntries(Object.keys(CREW).map(k => [k, int(0, { min: 0 })])),
        extra: int(0, { min: 0 }), officerPay: num(0, { min: 0 })
      }),
      // food and water: days this person has gone without.
      roster: new ArrayField(new SchemaField({ uuid: str(), food: int(0, { min: 0 }), water: int(0, { min: 0 }) })),
      officers: new SchemaField(Object.fromEntries(OFFICES.map(k => [k, str()]))),
      casualties: int(0, { min: 0 }),
      supplies: new SchemaField(Object.fromEntries(Object.keys(SUPPLIES).map(k => [k, int(0, { min: 0 })]))),
      hold: new ArrayField(new SchemaField({ name: str(), tons: num(0, { min: 0 }), worth: num(0, { min: 0 }) })),
      funds: num(0, { min: 0 }),
      voyage: new SchemaField({
        destination: str(), distance: num(0, { min: 0 }), miles: num(0, { min: 0 }),
        byOar: new BooleanField({ initial: false }), quiet: new BooleanField({ initial: false }),
        // Days since the hull was scraped and since the last full refit, and failed Morale checks at sea.
        careened: int(0, { min: 0 }), refitted: int(0, { min: 0 }), unrest: int(0, { min: 0 })
      }),
      battle: new SchemaField({
        active: new BooleanField({ initial: false }),
        foe: str(), range: choice(RANGE_LABELS, "sighted"),
        round: int(1, { min: 1 }), first: new BooleanField({ initial: false }),
        acting: new BooleanField({ initial: false }), done: new BooleanField({ initial: false }),
        cp: int(0), grappled: new BooleanField({ initial: false }),
        // This crew has gone over the side, fought this turn, and won.
        boarding: new BooleanField({ initial: false }), fought: new BooleanField({ initial: false }), won: new BooleanField({ initial: false }),
        sails: int(0, { min: 0 }),
        bolster: new SchemaField({ office: str(), cp: int(0, { min: 0 }) }),
        // Who has done what this turn; every effect used this battle; bonuses until the next turn; one-time triggers.
        acted: new ArrayField(new SchemaField({ who: str(), effect: str(), department: str(), general: new BooleanField({ initial: false }) })),
        used: new ArrayField(str()), boosts: new ArrayField(str()), marks: new ArrayField(str()),
        crises: new ArrayField(new SchemaField({ id: str(), key: str(), name: str(), text: str(), round: int(1), item: str() }))
      }),
      notes: new HTMLField({ required: true, blank: true })
    };
  }

  prepareDerivedData() {
    this.fit = fitOut(this.hull, [...(this.parent?.items ?? [])].filter(i => i.type === "shipPart").map(i => i.system));
    this.hp.max = this.fit.hp;
    this.ac = this.fit.ac;
  }

  /** The people of note aboard who still exist. */
  get people() {
    return this.roster.map(r => fromUuidSync(r.uuid)).filter(Boolean);
  }

  /** Crew Strength: hired is what can fall before the heroes suffer. */
  get strength() {
    const heroes = this.people.reduce((n, a) => n + personStrength({
      type: a.type, level: a.system.level, hd: a.system.hd,
      warrior: a.items.some(i => i.type === "class" && i.system.archetype === "warrior")
    }), 0);
    const hired = crewStrength(this.crew);
    const max = hired + heroes;
    return { hired, heroes, max, value: Math.max(0, max - this.casualties) };
  }
}
