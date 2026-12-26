import { int, num, pool, str } from "./fields.mjs";

const { HTMLField, SchemaField } = foundry.data.fields;

/**
 * Data model for creatures and NPCs, matching the WWN stat line:
 * HD, AC, Atk, Dmg, Shock, Move, ML, Inst, Skill, Save.
 */
export class NpcData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      hd: num(1, { min: 0 }),
      hp: pool(4, 4),
      ac: int(10),
      // Changed by effects such as Total Defense; attacks add it to the stat line's AC.
      bonuses: new SchemaField({ ac: int(0) }),
      attackBonus: int(1),
      attacks: int(1, { min: 0 }),
      damage: str("1d6"),
      shock: str(""),
      move: str("30'"),
      // Free text such as "undead" or "beast"; Splatter reads it for blood colours.
      creatureType: str(""),
      morale: int(7, { min: 2, max: 12 }),
      instinct: int(5, { min: 0, max: 10 }),
      skill: int(1),
      save: int(15),
      effort: int(0, { min: 0 }),
      initiativeBonus: int(0),
      // Coins a creature carries; loot piles are npc actors too.
      currency: new SchemaField({ cp: int(0, { min: 0 }), sp: int(0, { min: 0 }), gp: int(0, { min: 0 }) }),
      notes: new HTMLField({ required: true, blank: true })
    };
  }
}
