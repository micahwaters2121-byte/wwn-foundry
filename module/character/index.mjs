/** Registers the character tools: conditions, Morale, projects and file transfer. */
import { registerConditions } from "./conditions.mjs";
import { registerGrants } from "./grants.mjs";
import { registerGrittyRules } from "./gritty.mjs";
import { registerMorale } from "./morale.mjs";
import { registerProjectTime } from "./projects.mjs";
import { registerTransfer } from "./transfer.mjs";

export function registerCharacterTools() {
  registerConditions();
  registerGrittyRules();
  registerGrants();
  registerMorale();
  registerProjectTime();
  registerTransfer();
}
