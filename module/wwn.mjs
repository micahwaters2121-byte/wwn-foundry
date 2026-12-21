/**
 * Entry point for the Worlds Without Number (Automated) system.
 */
import { WWN } from "./config.mjs";
import * as models from "./data/_module.mjs";

Hooks.once("init", () => {
  console.log("wwn-auto | Initializing Worlds Without Number (Automated)");
  CONFIG.WWN = WWN;

  Object.assign(CONFIG.Actor.dataModels, {
    character: models.CharacterData,
    npc: models.NpcData
  });
  Object.assign(CONFIG.Item.dataModels, {
    weapon: models.WeaponData,
    armor: models.ArmorData,
    gear: models.GearData,
    skill: models.SkillData,
    focus: models.FocusData,
    class: models.ClassData,
    spell: models.SpellData,
    art: models.ArtData,
    feature: models.FeatureData
  });
});

Hooks.once("ready", () => {
  console.log(`wwn-auto | Ready (version ${game.system.version})`);
});
