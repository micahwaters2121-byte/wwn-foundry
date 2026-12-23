/** The look of our windows that styles alone can't do: names for the symbol tabs, and the banner picture. */
const SYSTEM = "wwn-auto";

/** Floating tabs show only their symbol, so each tab's name goes to its tooltip and to screen readers. */
export function nameTabs(app) {
  for (const tab of app.element.querySelectorAll(".wwn-rail :is(nav.tabs, nav.rail-tabs) > a")) {
    const name = tab.textContent.trim();
    tab.dataset.tooltip = name;
    tab.dataset.tooltipDirection = "RIGHT";
    tab.setAttribute("aria-label", name);
  }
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
