/**
 * Optional content. Origin foci (elves, dwarves and other demihumans) and the
 * optional rules a content module marks (classes, foci, weapons) are switched
 * on one by one by the GM; until then they are hidden from the builder,
 * advancement and the shops.
 */
import { gatherItems } from "./builder-app.mjs";
import { allowedFoci, ancestries, optionGroups } from "../rules/origins.mjs";

export { allowedFoci };

const SYSTEM = "wwn-auto";
const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export function enabledOrigins() {
  return game.settings.get(SYSTEM, "originFoci") ?? {};
}

/** Optional rules switched on: { name: true }. */
export function enabledOptions() {
  return game.settings.get(SYSTEM, "optionalContent") ?? {};
}

const OPTION_TYPES = ["class", "focus", "skill", "weapon", "armor", "gear", "art", "spell", "background", "package"];

class OriginSettings extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "wwn-origin-settings",
    tag: "form",
    classes: ["wwn-auto", "wwn-app"],
    position: { width: 480, height: 720 },
    window: { title: "WWN.Origins.title", icon: "fa-solid fa-dna", resizable: true },
    form: { handler: OriginSettings.#onSubmit, closeOnSubmit: true }
  };

  static PARTS = { body: { template: "systems/wwn-auto/templates/apps/origin-settings.hbs" } };

  async _prepareContext() {
    const items = (await Promise.all(OPTION_TYPES.map(t => gatherItems(t, { all: true })))).flat();
    const foci = items.filter(i => i.type === "focus");
    const enabled = enabledOrigins();
    const options = enabledOptions();
    return {
      hasContent: items.some(i => i.system?.option || i.system?.origin),
      options: optionGroups(items).map(g => ({ name: g.name, enabled: !!options[g.name], items: g.items.join(", ") })),
      ancestries: ancestries(foci).map(name => ({
        name, enabled: !!enabled[name],
        foci: foci.filter(f => f.system?.origin === name).map(f => f.name).join(", ")
      }))
    };
  }

  static async #onSubmit(event, form) {
    // Names may hold dots and other signs, so each box carries its own as a value.
    const ticked = name => Object.fromEntries([...form.querySelectorAll(`[name="${name}"]:checked`)].map(box => [box.value, true]));
    await game.settings.set(SYSTEM, "originFoci", ticked("origin"));
    await game.settings.set(SYSTEM, "optionalContent", ticked("option"));
  }
}

export function registerOrigins() {
  game.settings.register(SYSTEM, "originFoci", { scope: "world", config: false, type: Object, default: {} });
  game.settings.register(SYSTEM, "optionalContent", { scope: "world", config: false, type: Object, default: {} });
  game.settings.registerMenu(SYSTEM, "originFociMenu", {
    name: "WWN.Origins.title",
    label: "WWN.Origins.button",
    hint: "WWN.Origins.hint",
    icon: "fa-solid fa-dna",
    type: OriginSettings,
    restricted: true
  });
}
