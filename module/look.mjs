/** The look of our windows that styles alone can't do: tabs beside the window, and the banner picture. */
const SYSTEM = "wwn-auto";

/**
 * Move a window's tabs out of its content, so they float beside the frame and never cover it.
 * Foundry renders the tabs inside the content; a new set replaces the one already moved.
 */
export function floatTabs(app) {
  const root = app.element;
  const nav = root?.querySelector(".window-content :is(nav.tabs, nav.rail-tabs)");
  if (!nav || !root.classList.contains("wwn-rail")) return;
  root.querySelector(":scope > .wwn-floating")?.remove();
  nav.classList.add("wwn-floating");
  // Only the symbol shows, so the name goes to the tooltip and to screen readers.
  for (const tab of nav.querySelectorAll("a")) {
    const name = tab.textContent.trim();
    tab.dataset.tooltip = name;
    tab.dataset.tooltipDirection = "RIGHT";
    tab.setAttribute("aria-label", name);
  }
  root.append(nav);
}

/** Settings for the picture behind sheet titles and chat cards. */
export function registerLook() {
  game.settings.register(SYSTEM, "bannerArt", {
    name: "WWN.Settings.bannerArt.name",
    hint: "WWN.Settings.bannerArt.hint",
    scope: "world",
    config: true,
    type: String,
    choices: {
      none: "WWN.Settings.bannerArt.none",
      scenes: "WWN.Settings.bannerArt.scenes",
      custom: "WWN.Settings.bannerArt.custom"
    },
    default: "none",
    onChange: applyBanner
  });
  game.settings.register(SYSTEM, "bannerImage", {
    name: "WWN.Settings.bannerImage.name",
    hint: "WWN.Settings.bannerImage.hint",
    scope: "world",
    config: true,
    type: String,
    filePicker: "image",
    default: "",
    onChange: applyBanner
  });
  Hooks.once("ready", applyBanner);
}

/** Put the chosen banner on the page. Our own picture without a file is the same as none. */
export function applyBanner() {
  const { classList, style } = document.body;
  const art = game.settings.get(SYSTEM, "bannerArt");
  const image = game.settings.get(SYSTEM, "bannerImage");
  const custom = art === "custom" && !!image;
  classList.toggle("wwn-banner-scenes", art === "scenes");
  classList.toggle("wwn-banner-custom", custom);
  if (custom) style.setProperty("--wwn-banner-image", bannerUrl(image));
  else style.removeProperty("--wwn-banner-image");
}

/** A CSS url() for a Foundry data path or web address, safe to put in a style. */
export function bannerUrl(path, base = document.baseURI, route = p => foundry.utils.getRoute(p)) {
  const web = /^(https?:|data:)/i.test(path);
  const href = new URL(web ? path : route(path), base).href;
  return `url("${href.replace(/["\\\n]/g, c => encodeURIComponent(c))}")`;
}
