/**
 * Entry point for the Worlds Without Number (Automated) system.
 * Phase 1 only registers configuration; data models, sheets and
 * automation arrive in later phases.
 */
import { WWN } from "./config.mjs";

Hooks.once("init", () => {
  console.log("wwn-auto | Initializing Worlds Without Number (Automated)");
  CONFIG.WWN = WWN;
});

Hooks.once("ready", () => {
  console.log(`wwn-auto | Ready (version ${game.system.version})`);
});
