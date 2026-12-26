/**
 * Move a character between worlds as one file: the whole actor with its items
 * and effects, plus its portrait and token pictures when they are world uploads.
 */
const FORMAT = "wwn-character";
const MAX_IMAGE = 4 * 1024 * 1024;
const { DialogV2 } = foundry.applications.api;

/** Pictures that ship with Foundry or this system exist in every world. */
const everywhere = src => !src || /^(icons|systems\/wwn-auto|data:|https?:)/.test(src);

async function readImage(src) {
  if (everywhere(src)) return null;
  try {
    const blob = await (await fetch(foundry.utils.getRoute(src))).blob();
    if (!blob.type.startsWith("image/") || blob.size > MAX_IMAGE) return null;
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export async function exportCharacter(actor) {
  const data = actor.toObject();
  for (const key of ["_id", "folder", "ownership", "sort"]) delete data[key];
  const images = {};
  for (const src of new Set([data.img, data.prototypeToken?.texture?.src])) {
    const image = await readImage(src);
    if (image) images[src] = image;
  }
  const file = { format: FORMAT, version: 1, system: game.system.version, actor: data, images };
  const name = actor.name.slugify?.({ strict: true }) || "character";
  foundry.utils.saveDataToFile(JSON.stringify(file), "application/json", `${name}.wwn-character.json`);
}

/** Check a parsed file. Throws with a lang key when it can't be used. */
export function parseCharacterFile(text) {
  let file;
  try {
    file = JSON.parse(text);
  } catch {
    throw new Error("WWN.Transfer.notJson");
  }
  if (file?.format !== FORMAT || file.actor?.type !== "character") throw new Error("WWN.Transfer.wrongFile");
  if (file.version > 1) throw new Error("WWN.Transfer.tooNew");
  const data = structuredClone(file.actor);
  for (const key of ["_id", "folder", "ownership", "sort"]) delete data[key];
  // NPC links point into the old world.
  for (const h of data.system?.hirelings ?? []) h.actorUuid = "";
  return { data, images: file.images ?? {} };
}

async function restoreImages(data, images) {
  const moved = {};
  const Picker = foundry.applications.apps.FilePicker.implementation;
  const folder = `worlds/${game.world.id}/characters`;
  for (const [src, url] of Object.entries(images)) {
    if (!/^data:image\/(png|jpeg|webp|gif|avif);base64,/.test(url)) continue;
    try {
      const blob = await (await fetch(url)).blob();
      const name = src.split(/[\\/]/).pop().replace(/[^\w.-]/g, "_");
      await Picker.createDirectory("data", folder).catch(() => null);
      const result = await Picker.upload("data", folder, new File([blob], `${foundry.utils.randomID(6)}-${name}`, { type: blob.type }), {}, { notify: false });
      if (result?.path) moved[src] = result.path;
    } catch (err) {
      console.warn("wwn-auto | could not store a character picture", err);
    }
  }
  if (moved[data.img]) data.img = moved[data.img];
  const texture = data.prototypeToken?.texture;
  if (texture && moved[texture.src]) texture.src = moved[texture.src];
  return Object.keys(images).length === Object.keys(moved).length;
}

/** Ask for a file and import it over `actor`, or as a new character when none is given. */
export async function importCharacter(actor = null) {
  const file = await DialogV2.prompt({
    window: { title: game.i18n.localize("WWN.Transfer.import"), icon: "fa-solid fa-file-import" },
    content: `<div class="wwn-auto wwn-dialog"><p class="hint">${actor
      ? game.i18n.format("WWN.Transfer.replaceHint", { name: foundry.utils.escapeHTML(actor.name) }) : game.i18n.localize("WWN.Transfer.newHint")}</p>
      <label>${game.i18n.localize("WWN.Transfer.file")} <input type="file" name="file" accept=".json,application/json"></label></div>`,
    rejectClose: false,
    ok: { label: game.i18n.localize(actor ? "WWN.Transfer.replace" : "WWN.Transfer.import"), callback: (event, button) => button.form.elements.file.files[0] ?? null }
  });
  if (!file) return null;
  let parsed;
  try {
    parsed = parseCharacterFile(await file.text());
  } catch (err) {
    ui.notifications.error(game.i18n.localize(err.message));
    return null;
  }
  const { data, images } = parsed;
  const complete = await restoreImages(data, images);
  if (!complete) ui.notifications.warn(game.i18n.localize("WWN.Transfer.noPictures"));
  if (actor) return actor.importFromJSON(JSON.stringify(data));
  const created = await CONFIG.Actor.documentClass.create({ ...data, ownership: { default: 0, [game.user.id]: 3 } });
  created?.sheet.render(true);
  return created;
}

export function registerTransfer() {
  Hooks.on("renderActorDirectory", (app, element) => {
    const root = element instanceof HTMLElement ? element : element[0];
    if (!game.user.can("ACTOR_CREATE") || root.querySelector(".wwn-import")) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "wwn-import";
    button.innerHTML = `<i class="fa-solid fa-file-import"></i> ${game.i18n.localize("WWN.Transfer.import")}`;
    button.addEventListener("click", () => importCharacter());
    root.querySelector(".directory-header .header-actions")?.append(button);
  });
}
