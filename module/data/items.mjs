import { choice, int, num, str } from "./fields.mjs";

const { ArrayField, BooleanField, HTMLField, NumberField, SchemaField, SetField, StringField } = foundry.data.fields;

export const LOCATIONS = { readied: "WWN.Location.readied", stowed: "WWN.Location.stowed", other: "WWN.Location.other" };
const ATTRS = ["str", "dex", "con", "int", "wis", "cha"];

/** Fields shared by every item. */
class BaseItemData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      description: new HTMLField({ required: true, blank: true }),
      source: str()
    };
  }

  get isPhysical() {
    return false;
  }
}

/** Items that take up encumbrance. */
class PhysicalItemData extends BaseItemData {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      quantity: int(1, { min: 0 }),
      encumbrance: num(1, { min: 0 }),
      perItem: int(1, { min: 1 }),
      location: choice(LOCATIONS, "stowed"),
      cost: num(0, { min: 0 })
    };
  }

  get isPhysical() {
    return true;
  }
}

export class WeaponData extends PhysicalItemData {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      damage: str("1d6"),
      attributes: new SetField(new StringField({ choices: ATTRS }), { initial: ["str"] }),
      skill: choice({ punch: "WWN.Skill.punch", stab: "WWN.Skill.stab", shoot: "WWN.Skill.shoot" }, "stab"),
      shock: new SchemaField({ value: int(0, { min: 0 }), ac: int(0, { min: 0 }) }),
      // Enchantment: added to hit, damage and Shock.
      magicBonus: int(0, { min: 0, max: 3 }),
      range: new SchemaField({ normal: int(0, { min: 0 }), max: int(0, { min: 0 }) }),
      traits: new SetField(new StringField())
    };
  }
}

export class ArmorData extends PhysicalItemData {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      ac: int(10, { min: 0 }),
      category: choice({ light: "WWN.Armor.light", medium: "WWN.Armor.medium", heavy: "WWN.Armor.heavy", shield: "WWN.Armor.shield" }, "light")
    };
  }
}

export class GearData extends PhysicalItemData {}

export class SkillData extends BaseItemData {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      level: int(0, { min: -1, max: 4 }),
      attribute: new StringField({ required: true, blank: true, initial: "", choices: ["", ...ATTRS] }),
      combat: new BooleanField({ initial: false })
    };
  }
}

export class FocusData extends BaseItemData {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      level: int(1, { min: 1, max: 2 }),
      combat: new BooleanField({ initial: false }),
      bonusSkill: str(),
      // Ancestry for origin foci (e.g. "Elf"); blank for ordinary foci.
      origin: str(),
      // Attribute modifier changes (origin foci, p.311). options: "dex", "dex, int" or "any";
      // limit: ceiling for increases or floor for decreases; optional: the owner may skip it.
      modifiers: new ArrayField(new SchemaField({
        options: str(),
        value: int(0),
        limit: new NumberField({ required: true, nullable: true, integer: true, initial: null }),
        optional: new BooleanField({ initial: false })
      })),
      // The owner's pick for each modifier entry ("" until picked).
      modChoices: new ArrayField(str()),
      // The skill picked for this focus's bonus skill (Specialist rolls it with extra dice).
      skill: str(),
      levels: new SchemaField({
        one: new HTMLField({ required: true, blank: true }),
        two: new HTMLField({ required: true, blank: true })
      })
    };
  }
}

export class ClassData extends BaseItemData {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      partial: new BooleanField({ initial: false }),
      archetype: choice({ warrior: "WWN.Class.warrior", expert: "WWN.Class.expert", mage: "WWN.Class.mage", other: "WWN.Class.other" }, "other"),
      spellcaster: new BooleanField({ initial: false }),
      tradition: str(),
      bonusSkill: str(),
      // Effort: base + level of effortSkill + best modifier of effortAttributes. Blank skill: no Effort.
      effortSkill: str(),
      effortAttributes: str("int, cha"),
      effortBase: int(0),
      // Arts at first level: ones always gained, how many more to pick, and the art list to pick from.
      artTradition: str(),
      grantedArts: str(),
      artPicks: int(0, { min: 0 }),
      // On level-up: new spells learned (casters), and the levels that grant an art pick ("2, 4, 6").
      spellsPerLevel: int(0, { min: 0 }),
      artLevels: str(),
      hitDie: str("1d6"),
      progression: new ArrayField(new SchemaField({
        level: int(1, { min: 1, max: 10 }),
        attackBonus: int(0),
        focusPicks: str()
      }))
    };
  }
}

export class SpellData extends BaseItemData {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      level: int(1, { min: 1, max: 5 }),
      tradition: str(),
      prepared: new BooleanField({ initial: false }),
      // Automation: damage rolled on cast, the save targets make, and what a save does.
      damage: str(),
      // Blank means no save; choice() refuses blanks, so this field allows them.
      save: new StringField({
        required: true, blank: true, initial: "",
        choices: { "": "WWN.Spell.noSave", physical: "WWN.Save.physical", evasion: "WWN.Save.evasion", mental: "WWN.Save.mental", luck: "WWN.Save.luck" }
      }),
      onSave: choice({ none: "WWN.Spell.onSave.none", half: "WWN.Spell.onSave.half", negate: "WWN.Spell.onSave.negate" }, "none")
    };
  }
}

export class ArtData extends BaseItemData {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      tradition: str(),
      effort: choice({ none: "WWN.Effort.none", scene: "WWN.Effort.scene", day: "WWN.Effort.day", indefinite: "WWN.Effort.indefinite" }, "none"),
      // Legate Writs only: martial, skillful, sorcerous or universal.
      category: str()
    };
  }
}

export class FeatureData extends BaseItemData {}

/** A background: free skill, quick skills, and the Growth and Learning tables. */
export class BackgroundData extends BaseItemData {
  static defineSchema() {
    const entries = (n) => new ArrayField(str(), { initial: Array(n).fill("") });
    return {
      ...super.defineSchema(),
      freeSkill: str(),
      quickSkills: entries(2),
      growth: entries(6),
      learning: entries(8)
    };
  }
}

/** A starting equipment package: items (by compendium uuid where known) and cash. */
export class PackageData extends BaseItemData {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      contents: new ArrayField(new SchemaField({
        name: str(),
        uuid: str(),
        quantity: int(1, { min: 1 }),
        location: choice(LOCATIONS, "stowed")
      })),
      silver: int(0, { min: 0 })
    };
  }
}

/**
 * A heroic class (Deluxe p.356-357): layered on top of the ordinary classes it
 * blends. kind picks the rules: warrior, expert, mage or adventurer.
 */
export class HeroicData extends BaseItemData {
  static defineSchema() {
    return {
      ...super.defineSchema(),
      kind: choice({ warrior: "WWN.Heroic.kind.warrior", expert: "WWN.Heroic.kind.expert", mage: "WWN.Heroic.kind.mage", adventurer: "WWN.Heroic.kind.adventurer" }, "warrior"),
      // The Fray this hero uses (an Adventurer picks one of their archetypes; blank until picked).
      fray: new StringField({ required: true, blank: true, initial: "", choices: { "": "WWN.Heroic.noFray", warrior: "WWN.Heroic.kind.warrior", expert: "WWN.Heroic.kind.expert", mage: "WWN.Heroic.kind.mage" } }),
      // Heroic Expert's Heroic Skill, raised to level-4.
      heroicSkill: str()
    };
  }
}
