/**
 * Entry point for the Worlds Without Number (Automated) system.
 */
import { WWN } from "./config.mjs";
import * as models from "./data/_module.mjs";
import { WwnActor } from "./documents/actor.mjs";
import { WwnCharacterSheet } from "./sheets/character-sheet.mjs";
import { WwnNpcSheet } from "./sheets/npc-sheet.mjs";
import { WwnItemSheet } from "./sheets/item-sheet.mjs";
import { registerNoticeSetting, showFanNotice } from "./notice.mjs";
import { registerAttackCards } from "./combat/attack-card.mjs";
import { registerCombat } from "./combat/combat.mjs";
import { registerSecrecySetting } from "./secrecy.mjs";
import { registerLook } from "./look.mjs";
import { registerAnimationBridge } from "./animation/bridge.mjs";
import { registerDefeat } from "./combat/defeat.mjs";
import { registerCombatActionExpiry } from "./combat/actions.mjs";
import { registerSpellCards } from "./combat/spell-card.mjs";
import { registerSplatter } from "./integrations/splatter.mjs";
import { registerTokenActionHud } from "./integrations/token-action-hud.mjs";
import { registerItemPiles } from "./integrations/item-piles.mjs";
import { registerCarousel } from "./integrations/carousel.mjs";
import { registerReactions } from "./combat/reaction.mjs";
import { registerOrigins } from "./builder/origins.mjs";
import { registerMigrations } from "./migrations.mjs";
import { registerAdvancementSettings } from "./builder/advancement-app.mjs";
import { GM_PARTIALS, registerGmTools } from "./gm/register.mjs";
import { registerCharacterTools } from "./character/index.mjs";
import { registerTime } from "./time/_module.mjs";
import { registerShips } from "./ship/register.mjs";
import { registerHeroicSettings, registerUnbroken } from "./heroic.mjs";
import { registerGrappling } from "./combat/grapple.mjs";
import { registerCheckCards } from "./combat/check-card.mjs";
import { claimLeadWindow } from "./lead-window.mjs";

const PARTIALS = [
  "systems/wwn-auto/templates/actor/inventory-list.hbs",
  "systems/wwn-auto/templates/actor/sheet-search.hbs",
  "systems/wwn-auto/templates/actor/item-summary.hbs",
  "systems/wwn-auto/templates/actor/legate-panel.hbs",
  "systems/wwn-auto/templates/ship/item-fields.hbs",
  ...GM_PARTIALS
];

Hooks.once("init", async () => {
  claimLeadWindow();
  console.log("wwn-auto | Initializing Worlds Without Number (Automated)");
  CONFIG.WWN = WWN;
  registerNoticeSetting();
  registerAttackCards();
  registerCombat();
  registerSecrecySetting();
  registerLook();
  registerAnimationBridge();
  registerDefeat();
  registerCombatActionExpiry();
  registerSpellCards();
  registerGrappling();
  registerSplatter();
  registerReactions();
  registerTokenActionHud();
  registerItemPiles();
  registerCarousel();
  registerOrigins();
  registerMigrations();
  registerAdvancementSettings();
  registerCharacterTools();
  registerHeroicSettings();
  registerUnbroken();
  registerCheckCards();
  CONFIG.Actor.documentClass = WwnActor;
  registerTime();
  registerShips();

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
    feature: models.FeatureData,
    background: models.BackgroundData,
    package: models.PackageData,
    heroic: models.HeroicData
  });

  const { DocumentSheetConfig } = foundry.applications.apps;
  DocumentSheetConfig.registerSheet(Actor, "wwn-auto", WwnCharacterSheet, {
    types: ["character"], makeDefault: true, label: "WWN.Sheet.character"
  });
  DocumentSheetConfig.registerSheet(Actor, "wwn-auto", WwnNpcSheet, {
    types: ["npc"], makeDefault: true, label: "WWN.Sheet.npc"
  });
  DocumentSheetConfig.registerSheet(Item, "wwn-auto", WwnItemSheet, {
    makeDefault: true, label: "WWN.Sheet.item"
  });

  registerGmTools();

  Handlebars.registerHelper("wwnInc", n => Number(n) + 1);
  // Loose compare for form values: selects submit strings, state may hold numbers or SafeStrings.
  Handlebars.registerHelper("wwnEq", (a, b) => String(a ?? "") === String(b ?? ""));
  await foundry.applications.handlebars.loadTemplates(PARTIALS);
});

Hooks.once("ready", () => {
  console.log(`wwn-auto | Ready (version ${game.system.version})`);
  showFanNotice();
});
