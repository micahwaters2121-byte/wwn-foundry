/**
 * Origin foci (elves, dwarves and other demihumans) are optional. Each
 * ancestry is switched on separately by the GM; until then its foci are hidden
 * from the builder and from advancement.
 */
import { gatherItems } from "./builder-app.mjs";
import { allowedFoci, ancestries } from "../rules/origins.mjs";

export { allowedFoci };

const SYSTEM = "wwn-auto";
const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export function enabledOrigins() {
  return game.settings.get(SYSTEM, "originFoci") ?? {};
}

class OriginSettings extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "wwn-origin-settings",
    tag: "form",
    classes: ["wwn-auto", "wwn-app"],
    position: { width: 420 },
    window: { title: "WWN.Origins.title", icon: "fa-solid fa-dna" },
    form: { handler: OriginSettings.#onSubmit, closeOnSubmit: true }
  };

  static PARTS = { body: { template: "systems/wwn-auto/templates/apps/origin-settings.hbs" } };

  async _prepareContext() {
    const foci = await gatherItems("focus");
    const enabled = enabledOrigins();
    return {
      ancestries: ancestries(foci).map(name => ({
        name, enabled: !!enabled[name],
        foci: foci.filter(f => f.system?.origin === name).map(f => f.name).join(", ")
      }))
    };
  }

  static async #onSubmit(event, form, formData) {
    const data = formData.object;
    const value = Object.fromEntries(Object.entries(data).filter(([, on]) => on).map(([k]) => [k, true]));
    await game.settings.set(SYSTEM, "originFoci", value);
  }
}

export function registerOrigins() {
  game.settings.register(SYSTEM, "originFoci", { scope: "world", config: false, type: Object, default: {} });
  game.settings.registerMenu(SYSTEM, "originFociMenu", {
    name: "WWN.Origins.title",
    label: "WWN.Origins.button",
    hint: "WWN.Origins.hint",
    icon: "fa-solid fa-dna",
    type: OriginSettings,
    restricted: true
  });
}
