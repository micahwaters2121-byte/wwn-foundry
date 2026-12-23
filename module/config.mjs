/** Static system configuration, exposed as CONFIG.WWN. */
export const WWN = {
  attributes: {
    str: "WWN.Attribute.str",
    dex: "WWN.Attribute.dex",
    con: "WWN.Attribute.con",
    int: "WWN.Attribute.int",
    wis: "WWN.Attribute.wis",
    cha: "WWN.Attribute.cha"
  },
  saves: {
    physical: "WWN.Save.physical",
    evasion: "WWN.Save.evasion",
    mental: "WWN.Save.mental",
    luck: "WWN.Save.luck"
  },
  weaponSkills: { punch: "WWN.Skill.punch", stab: "WWN.Skill.stab", shoot: "WWN.Skill.shoot", magic: "WWN.Skill.magic" },
  armorCategories: { light: "WWN.Armor.light", medium: "WWN.Armor.medium", heavy: "WWN.Armor.heavy", shield: "WWN.Armor.shield" },
  skillAttributes: {
    "": "WWN.Skill.noAttribute",
    str: "WWN.Attribute.str", dex: "WWN.Attribute.dex", con: "WWN.Attribute.con",
    int: "WWN.Attribute.int", wis: "WWN.Attribute.wis", cha: "WWN.Attribute.cha"
  },
  effortCosts: { none: "WWN.Effort.none", scene: "WWN.Effort.scene", day: "WWN.Effort.day", indefinite: "WWN.Effort.indefinite" },
  difficulties: { "": "WWN.Check.noDifficulty", 6: "WWN.Check.d6", 8: "WWN.Check.d8", 10: "WWN.Check.d10", 12: "WWN.Check.d12", 14: "WWN.Check.d14" },
  classArchetypes: { warrior: "WWN.Class.warrior", expert: "WWN.Class.expert", mage: "WWN.Class.mage", other: "WWN.Class.other" },
  /** Skill names used by the builder for "Any Skill" picks and the hobby skill. */
  skills: [
    "Administer", "Connect", "Convince", "Craft", "Exert", "Heal", "Know", "Lead", "Magic",
    "Notice", "Perform", "Pray", "Punch", "Ride", "Sail", "Shoot", "Sneak", "Stab", "Survive", "Trade", "Work"
  ],
  locations: { readied: "WWN.Location.readied", stowed: "WWN.Location.stowed", other: "WWN.Location.other" }
};
