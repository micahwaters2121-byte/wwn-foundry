/**
 * What an item brings with it when a character gains it, from its
 * flags.wwn-auto: grantsItems (weapons, a shield), grantsFocus (a focus, or a
 * free pick), grantsArt (an art, or a pick from its list) and grantsPoints
 * (skill points for non-combat skills). Losing the item takes its items away.
 */
import { postNotice } from "../combat/check-card.mjs";
import { artList, baseArtName } from "../rules/builder.mjs";
import { singleLevel } from "../rules/foci.mjs";
import { gatherItems } from "../builder/builder-app.mjs";

const SYSTEM = "wwn-auto";
const same = (a, b) => baseArtName(a) === baseArtName(b);

async function copyOf(uuid, source) {
  const data = (await fromUuid(uuid)).toObject();
  delete data._id;
  data.flags = { ...data.flags, [SYSTEM]: { ...data.flags?.[SYSTEM], grantedBy: source.id } };
  return data;
}

/** A level of a focus: gained, raised, or a free Focus pick when it is already at its best. */
async function grantFocus(actor, item, name) {
  const owned = actor.items.find(i => i.type === "focus" && same(i.name, name));
  if (owned && owned.system.level < 2 && !singleLevel(owned.system)) return owned.update({ "system.level": 2 });
  const found = !owned && (await gatherItems("focus")).find(f => same(f.name, name));
  if (found) return actor.createEmbeddedDocuments("Item", [await copyOf(found.uuid, item)]);
  await actor.update({ "system.advancement.focusPicks": actor.system.advancement.focusPicks + 1 });
  return pickNotice(actor, item, "focus");
}

/** An art, or a pick from its list when the character has it already. */
async function grantArt(actor, item, { name, tradition }) {
  const list = artList({ artTradition: tradition });
  const isIt = a => same(a.name, name) && artList({ artTradition: a.system.tradition }) === list;
  const found = !actor.items.some(i => i.type === "art" && isIt(i)) && (await gatherItems("art")).find(isIt);
  if (found) return actor.createEmbeddedDocuments("Item", [await copyOf(found.uuid, item)]);
  const picks = actor.system.advancement.artPicks ?? {};
  await actor.update({ "system.advancement.artPicks": { ...picks, [list]: (picks[list] ?? 0) + 1 } });
  return pickNotice(actor, item, "art");
}

function pickNotice(actor, item, what) {
  return postNotice({ actor, label: item.name, lines: [game.i18n.localize(`WWN.Grant.${what}`)] });
}

/** Give a character everything a new item brings. */
export async function applyGrants(item) {
  const actor = item.parent;
  const flags = item.flags?.[SYSTEM] ?? {};
  if (actor?.type !== "character" || flags.granted) return;
  const { grantsItems, grantsFocus, grantsArt, grantsPoints } = flags;
  if (!grantsItems && !grantsFocus && !grantsArt && !grantsPoints) return;
  // Remembered on the item, so importing or copying the character doesn't give everything twice.
  await item.update({ [`flags.${SYSTEM}.granted`]: true });
  if (grantsItems) {
    await actor.createEmbeddedDocuments("Item", grantsItems.map(data => ({ ...data, flags: { [SYSTEM]: { grantedBy: item.id } } })));
  }
  if (grantsFocus) await grantFocus(actor, item, grantsFocus);
  if (grantsArt) await grantArt(actor, item, grantsArt);
  if (grantsPoints) {
    await actor.update({ "system.advancement.expertPoints": actor.system.advancement.expertPoints + Number(grantsPoints) });
  }
}

/* One character's grants run one after another, so two picks never overwrite each other. */
const queues = new Map();

export function registerGrants() {
  Hooks.on("createItem", (item, options, userId) => {
    if (userId !== game.user.id || !item.parent) return;
    const key = item.parent.uuid;
    const next = (queues.get(key) ?? Promise.resolve()).then(() => applyGrants(item)).catch(err => console.error("wwn-auto | could not add what an item brings", err));
    queues.set(key, next);
    next.then(() => { if (queues.get(key) === next) queues.delete(key); });
  });
  Hooks.on("deleteItem", async (item, options, userId) => {
    const actor = item.parent;
    if (userId !== game.user.id || actor?.type !== "character") return;
    // Everything may be going at once when a character is rebuilt; only delete what is still there.
    const ids = actor.items.filter(i => i.getFlag(SYSTEM, "grantedBy") === item.id).map(i => i.id);
    for (const id of ids) if (actor.items.has(id)) await actor.deleteEmbeddedDocuments("Item", [id]);
  });
}
