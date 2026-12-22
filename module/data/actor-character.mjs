import { int, pool, str } from "./fields.mjs";
import { classEffortMax, effortAvailable } from "../rules/checks.mjs";
import { characterToolsSchema } from "../character/data.mjs";
import { castingLimits, castingTable } from "../rules/spellcasting.mjs";
import {
  ATTRIBUTE_KEYS, armorClass, attributeModifiers, baseAttackBonus, coinEncumbrance,
  encumbrance, itemEncumbrance, savingThrows, systemStrainMax
} from "../rules/derived.mjs";

const { BooleanField, SchemaField, HTMLField, ObjectField } = foundry.data.fields;

const attribute = () => new SchemaField({ value: int(10, { min: 3, max: 18 }) });
const saveBonus = () => int(0);

/** Data model for player characters. */
export class CharacterData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      attributes: new SchemaField(Object.fromEntries(ATTRIBUTE_KEYS.map(k => [k, attribute()]))),
      level: int(1, { min: 1, max: 10 }),
      xp: int(0, { min: 0 }),
      hp: pool(1, 1),
      strain: new SchemaField({ value: int(0, { min: 0 }) }),
      effort: new SchemaField({
        max: int(0, { min: 0 }),
        scene: int(0, { min: 0 }),
        day: int(0, { min: 0 }),
        indefinite: int(0, { min: 0 })
      }),
      frail: new BooleanField({ initial: false }),
      // Spells cast since the last night's rest.
      spellsCast: int(0, { min: 0 }),
      advancement: new SchemaField({
        skillPoints: int(0, { min: 0 }),
        expertPoints: int(0, { min: 0 }),
        attributeBoosts: int(0, { min: 0, max: 5 }),
        focusPicks: int(0, { min: 0 }),
        spellPicks: int(0, { min: 0 }),
        // Art picks owed, per art list.
        artPicks: new ObjectField()
      }),
      bonuses: new SchemaField({
        ac: int(0),
        attack: int(0),
        saves: new SchemaField({
          physical: saveBonus(), evasion: saveBonus(), mental: saveBonus(), luck: saveBonus()
        })
      }),
      currency: new SchemaField({ cp: int(0, { min: 0 }), sp: int(0, { min: 0 }), gp: int(0, { min: 0 }) }),
      details: new SchemaField({
        background: str(),
        origin: str(),
        goal: str(),
        biography: new HTMLField({ required: true, blank: true })
      }),
      ...characterToolsSchema()
    };
  }

  prepareDerivedData() {
    const scores = Object.fromEntries(ATTRIBUTE_KEYS.map(k => [k, this.attributes[k].value]));
    const mods = attributeModifiers(scores);
    for (const k of ATTRIBUTE_KEYS) this.attributes[k].mod = mods[k];

    const items = this.parent?.items ?? [];
    const ofType = type => items.filter(i => i.type === type);

    this.saves = savingThrows(this.level, mods, this.bonuses.saves);
    this.strain.max = systemStrainMax(scores.con);
    // Classes with an Effort formula set the maximum; otherwise the sheet value stands.
    // Two traditions have separate pools in the book; the sheet tracks one, so the larger is used.
    const skillLevel = name => {
      const skill = items.find(i => i.type === "skill" && i.name.toLowerCase() === name.toLowerCase());
      return skill ? skill.system.level : -1;
    };
    const pools = ofType("class").filter(c => c.system.effortSkill).map(c => classEffortMax({
      base: c.system.effortBase,
      skillLevel: skillLevel(c.system.effortSkill),
      mods,
      attributes: c.system.effortAttributes.split(",").map(a => a.trim().toLowerCase()).filter(a => a in mods)
    }));
    this.effort.auto = pools.length > 0;
    if (pools.length) this.effort.max = Math.max(...pools);
    this.effort.available = effortAvailable(this.effort);

    // Spell slots from the Mage spellcasting tables.
    const casting = castingLimits(castingTable(ofType("class").map(c => c.system)), this.level, this.spellsCast);
    this.casting = casting && { ...casting, preparedCount: ofType("spell").filter(s => s.system.prepared).length };

    // Armor Class from the best Readied armor and shield.
    const worn = ofType("armor").filter(i => i.system.location === "readied");
    const best = kind => {
      const acs = worn.filter(i => (i.system.category === "shield") === (kind === "shield")).map(i => i.system.ac);
      return acs.length ? Math.max(...acs) : null;
    };
    this.ac = armorClass({ armor: best("armor"), shield: best("shield"), dexMod: mods.dex, bonus: this.bonuses.ac });

    // Attack bonus from class progressions (partial classes do not stack).
    const progressions = ofType("class").map(c => c.system.progression);
    this.attackBonus = baseAttackBonus(this.level, progressions) + this.bonuses.attack;

    // Encumbrance from physical items plus coins.
    let readied = 0;
    let stowed = 0;
    for (const item of items) {
      if (!item.system.isPhysical) continue;
      const enc = itemEncumbrance(item.system);
      if (item.system.location === "readied") readied += enc;
      else if (item.system.location === "stowed") stowed += enc;
    }
    const { cp, sp, gp } = this.currency;
    stowed += coinEncumbrance(cp + sp + gp);
    this.encumbrance = encumbrance(scores.str, readied, stowed);
  }
}
