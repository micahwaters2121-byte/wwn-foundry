import { choice, int, num, str } from "./fields.mjs";
import { OFFICES, PART_KINDS } from "../rules/ships.mjs";
import { RANGE_LABELS, SIZE_LABELS } from "./actor-ship.mjs";

const { BooleanField, HTMLField, NumberField, SchemaField } = foundry.data.fields;
const labels = (keys, prefix) => Object.fromEntries(keys.map(k => [k, `${prefix}.${k}`]));

export const PART_LABELS = labels(PART_KINDS, "WWN.Ship.part");
export const HARM_LABELS = labels(["hull", "crew"], "WWN.Ship.harm");
export const FITTING_EFFECTS = ["hpPercent", "ac", "grace", "graceLimit", "milesPercent", "cargoPercent", "boarding", "mounts"];
export const DEPARTMENTS = labels([...OFFICES, "general"], "WWN.Ship.office");
/** What the system knows how to carry out. A blank effect posts the action and lets the GM decide. */
export const ACTION_EFFECTS = [
  "bolster", "holdCourse", "intoFire", "confound", "crossT", "ram", "setCourse", "damageControl", "emergencyRepair", "grapple",
  "stepLively", "tend", "fireAll", "fireReady", "ready", "aimGuns", "aimSails", "engage", "cutGrapples", "defend", "press", "glory",
  "beyond", "crisis", "deed", "duty", "fight"
];
export const EFFECT_LABELS = { "": "WWN.Ship.effect.none", ...labels(ACTION_EFFECTS, "WWN.Ship.effect") };
export const LIMIT_LABELS = { "": "WWN.Ship.limit.none", round: "WWN.Ship.limit.round", battle: "WWN.Ship.limit.battle" };

/** A mounted weapon, an armed unit, a ram or a fitting. */
export class ShipPartData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      description: new HTMLField({ required: true, blank: true }), source: str(),
      kind: choice(PART_LABELS, "gun"),
      size: choice(SIZE_LABELS, "small"),
      cost: num(0, { min: 0 }), costPercent: num(0, { min: 0 }), tons: num(0, { min: 0 }), tonsPercent: num(0, { min: 0 }),
      crew: int(0, { min: 0 }),
      // Blank uses the ship's own hit bonus.
      hitBonus: new NumberField({ required: true, nullable: true, integer: true, initial: null }),
      range: choice(RANGE_LABELS, "near"), damage: str("1d6"), harm: choice(HARM_LABELS, "hull"),
      // A second kind of shot. Leave the damage blank if there is none.
      alt: new SchemaField({ name: str(), range: choice(RANGE_LABELS, "near"), damage: str(), harm: choice(HARM_LABELS, "crew") }),
      effects: new SchemaField(Object.fromEntries(FITTING_EFFECTS.map(k => [k, int(0)]))),
      disabled: new BooleanField({ initial: false })
    };
  }
}

/** Something an officer can do in a ship's turn. */
export class ShipActionData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      description: new HTMLField({ required: true, blank: true }), source: str(),
      department: choice(DEPARTMENTS, "general"),
      cost: int(0), order: int(0),
      effect: str("", { choices: EFFECT_LABELS }), limit: str("", { choices: LIMIT_LABELS })
    };
  }
}

/** Extra context for the item sheet of a ship part or action. */
export function shipItemContext(item) {
  if (!["shipPart", "shipAction"].includes(item.type)) return null;
  return {
    kinds: PART_LABELS, sizes: SIZE_LABELS, ranges: RANGE_LABELS, harms: HARM_LABELS, departments: DEPARTMENTS,
    actionEffects: EFFECT_LABELS, limits: LIMIT_LABELS, isFitting: item.system.kind === "fitting",
    effects: FITTING_EFFECTS.map(key => ({ key, label: `WWN.Ship.item.fx.${key}`, value: item.system.effects?.[key] ?? 0 }))
  };
}
