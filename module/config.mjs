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
  weaponSkills: { punch: "WWN.Skill.punch", stab: "WWN.Skill.stab", shoot: "WWN.Skill.shoot" },
  armorCategories: { light: "WWN.Armor.light", medium: "WWN.Armor.medium", heavy: "WWN.Armor.heavy", shield: "WWN.Armor.shield" },
  skillAttributes: {
    "": "WWN.Skill.noAttribute",
    str: "WWN.Attribute.str", dex: "WWN.Attribute.dex", con: "WWN.Attribute.con",
    int: "WWN.Attribute.int", wis: "WWN.Attribute.wis", cha: "WWN.Attribute.cha"
  },
  effortCosts: { none: "WWN.Effort.none", instant: "WWN.Effort.instant", scene: "WWN.Effort.scene", day: "WWN.Effort.day" },
  locations: { readied: "WWN.Location.readied", stowed: "WWN.Location.stowed", other: "WWN.Location.other" }
};
