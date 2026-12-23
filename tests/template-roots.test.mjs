import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/**
 * Foundry's HandlebarsApplicationMixin requires every template part to render
 * exactly one root element. Count top-level elements after removing
 * Handlebars expressions.
 */
const VOID = new Set(["img", "input", "br", "hr", "meta", "link"]);

function topLevelElements(source) {
  const html = source.replace(/{{!--[\s\S]*?--}}/g, "").replace(/{{[\s\S]*?}}/g, "");
  let depth = 0;
  let roots = 0;
  for (const [, closing, name, selfClose] of html.matchAll(/<(\/?)([a-zA-Z][\w-]*)[^>]*?(\/?)>/g)) {
    if (closing) { depth--; continue; }
    if (depth === 0) roots++;
    if (!VOID.has(name.toLowerCase()) && !selfClose) depth++;
  }
  return roots;
}

const PARTS = [
  "templates/actor/character-header.hbs",
  "templates/actor/character-main.hbs",
  "templates/actor/character-inventory.hbs",
  "templates/actor/character-magic.hbs",
  "templates/actor/character-biography.hbs",
  "templates/character/downtime-tab.hbs",
  "templates/character/journal-tab.hbs",
  "templates/character/spellbook.hbs",
  "templates/character/crafting.hbs",
  "templates/actor/character-sidebar.hbs",
  "templates/actor/character-combat.hbs",
  "templates/actor/character-effects.hbs",
  "templates/actor/npc-sidebar.hbs",
  "templates/actor/npc-header.hbs",
  "templates/actor/npc-main.hbs",
  "templates/actor/npc-inventory.hbs",
  "templates/actor/npc-biography.hbs",
  "templates/actor/npc-effects.hbs",
  "templates/item/item-sheet.hbs",
  "templates/time/time-bar.hbs",
  "templates/time/calendar.hbs",
  "templates/time/calendar-settings.hbs",
  "templates/time/dungeon.hbs",
  "templates/time/party-header.hbs",
  "templates/time/party-travel.hbs",
  "templates/time/party-members.hbs",
  "templates/time/party-supplies.hbs",
  "templates/time/party-regions.hbs",
  "templates/time/party-notes.hbs",
  "templates/ship/sidebar.hbs",
  "templates/ship/header.hbs",
  "templates/ship/battle.hbs",
  "templates/ship/crew.hbs",
  "templates/ship/hull.hbs",
  "templates/ship/hold.hbs",
  "templates/ship/voyage.hbs",
  "templates/ship/notes.hbs",
  "templates/builder/builder.hbs",
  "templates/builder/advancement.hbs",
  "templates/faction/sheet.hbs",
  "templates/faction/turn.hbs",
  "templates/gm/tools.hbs"
];

describe("template parts", () => {
  for (const file of PARTS) {
    it(`${file} has a single root element`, () => {
      expect(topLevelElements(readFileSync(file, "utf8"))).toBe(1);
    });
  }
});
