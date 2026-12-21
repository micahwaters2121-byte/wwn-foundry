/** Descriptions for the builder's info panel, read from the item itself. */
export async function itemInfo(uuid) {
  if (!uuid) return null;
  const item = await fromUuid(uuid);
  if (!item) return null;
  const sys = item.system ?? {};
  let html = sys.description ?? "";
  if (item.type === "focus") {
    const level = (label, text) => text ? `<h4>${game.i18n.localize(label)}</h4>${text}` : "";
    html += level("WWN.Focus.levelOne", sys.levels?.one) + level("WWN.Focus.levelTwo", sys.levels?.two);
  }
  if (item.type === "background" && sys.freeSkill) {
    html = `<p><strong>${game.i18n.localize("WWN.Background.freeSkill")}:</strong> ${sys.freeSkill}</p>${html}`;
  }
  const enriched = await foundry.applications.ux.TextEditor.implementation.enrichHTML(
    html || `<p>${game.i18n.localize("WWN.NoDescription")}</p>`, { relativeTo: item });
  return { uuid, name: item.name, img: item.img, type: game.i18n.localize(`TYPES.Item.${item.type}`), html: enriched };
}
