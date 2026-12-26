import { choice, int, pool, str } from "./fields.mjs";
import { ASSET_CATEGORIES, FACTION_STATS, FACTION_TRAITS, GOAL_METRICS, MAGIC_RATINGS } from "../rules/factions.mjs";

const { BooleanField, HTMLField, SchemaField, SetField, StringField } = foundry.data.fields;
const labels = (group, ids) => Object.fromEntries(ids.map(id => [id, `WWN.Faction.${group}.${id}`]));
const flag = () => new BooleanField({ initial: false });
const optionalStat = () => new StringField({ required: true, blank: true, initial: "", choices: ["", ...FACTION_STATS] });

class FactionItemData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return { description: new HTMLField({ required: true, blank: true }), source: str() };
  }

  get isPhysical() {
    return false;
  }
}

/** Something a faction owns and acts with. Category "base" is a Base of Influence. */
export class AssetData extends FactionItemData {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      category: choice(labels("category", ASSET_CATEGORIES), "force"),
      rating: int(1, { min: 0, max: 8 }),
      cost: int(1, { min: 0 }),
      hp: pool(1, 1),
      magic: choice(labels("magicRating", MAGIC_RATINGS), "none"),
      attack: new SchemaField({ stat: optionalStat(), against: optionalStat(), damage: str(), special: flag(),
        // A failed attack draws no counterattack.
        noCounter: flag() }),
      counter: str(),
      upkeep: int(0, { min: 0 }),
      income: int(0, { min: 0 }),
      subtle: flag(),
      stealth: flag(),
      startsStealthed: flag(),
      // Has a free action or other ability used in the ability step, and its price.
      action: flag(),
      actionCost: int(0, { min: 0 }),
      // The base at the faction's headquarters.
      primary: flag(),
      disabled: flag(),
      unsellable: flag(),
      location: str()
    };
  }
}

/** A quality of a faction. The traits switch on rules the system automates. */
export class FactionTagData extends FactionItemData {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      traits: new SetField(new StringField({ choices: labels("trait", FACTION_TRAITS) }))
    };
  }
}

/** A goal a faction can adopt. Formulas may use @cunning, @force and @wealth. */
export class FactionGoalData extends FactionItemData {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      metric: choice(labels("metric", GOAL_METRICS), "manual"),
      difficulty: str("1"),
      target: str("1"),
      // Giving it up costs the faction nothing.
      freeDrop: flag()
    };
  }
}
