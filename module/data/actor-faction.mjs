import { choice, int, pool, str } from "./fields.mjs";
import { FACTION_STATS, GOAL_METRICS, MAGIC_RATINGS, factionIncome, factionMaxHp, factionUpkeep } from "../rules/factions.mjs";

const { ArrayField, BooleanField, HTMLField, SchemaField } = foundry.data.fields;
const labels = (group, ids) => Object.fromEntries(ids.map(id => [id, `WWN.Faction.${group}.${id}`]));

/** Data model for factions: organisations that act in the background each faction turn. */
export class FactionData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      cunning: int(1, { min: 1, max: 8 }),
      force: int(1, { min: 1, max: 8 }),
      wealth: int(1, { min: 1, max: 8 }),
      magic: choice(labels("magicRating", MAGIC_RATINGS), "none"),
      treasure: int(0, { min: 0 }),
      xp: int(0, { min: 0 }),
      hp: pool(3, 3),
      headquarters: str(),
      goal: new SchemaField({
        name: str(),
        description: new HTMLField({ required: true, blank: true }),
        metric: choice(labels("metric", GOAL_METRICS), "manual"),
        difficulty: int(1, { min: 0 }),
        target: int(1, { min: 1 }),
        progress: int(0, { min: 0 }),
        freeDrop: new BooleanField({ initial: false })
      }),
      // Set when a goal is abandoned: the next turn has no action or asset abilities.
      paralysed: new BooleanField({ initial: false }),
      notes: new HTMLField({ required: true, blank: true }),
      history: new ArrayField(new SchemaField({ turn: int(0, { min: 0 }), text: str() }))
    };
  }

  prepareDerivedData() {
    this.hp.max = factionMaxHp(this);
    const items = [...(this.parent?.items ?? [])];
    const assets = items.filter(i => i.type === "asset");
    // The headquarters' base always has the faction's own maximum.
    for (const a of assets) if (a.system.category === "base" && a.system.primary) a.system.hp.max = this.hp.max;
    this.traits = [...new Set(items.filter(i => i.type === "factionTag").flatMap(i => [...i.system.traits]))];
    const active = assets.map(a => a.system);
    this.income = factionIncome(this, active.filter(a => !a.disabled));
    this.upkeep = factionUpkeep(this, active);
    this.assetCounts = Object.fromEntries(FACTION_STATS.map(k => [k, active.filter(a => a.category === k).length]));
  }
}
