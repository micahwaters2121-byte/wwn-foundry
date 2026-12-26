/**
 * The treasure generator: a trove's silver value, valuables, and magic items
 * picked from flagged items or built from a weapon or armor and flagged
 * abilities. Nothing touches the world until the trove is placed.
 */
import { gmOnly } from "../secrecy.mjs";
import { splitValue, weightedPick } from "../rules/generators.mjs";
import { copyData, drawResults, ensureFolder, escapeHtml, gatherFlagged, gatherType, resultText } from "./content.mjs";

const SYSTEM = "wwn-auto";
export const MAGIC_CATEGORIES = ["elixir", "device", "calyx", "grimoire", "salvage", "weapon", "armor", "shield"];
export const GRADES = ["Minor", "Major", "Great"];
const FORGED = ["weapon", "armor", "shield"];

export async function gatherTreasure(tables) {
  const own = tables.filter(t => t.flag.kind === "treasure");
  const variants = field => own.filter(t => t.flag.field === field && t.flag.variant)
    .sort((a, b) => (a.flag.order ?? 0) - (b.flag.order ?? 0)).map(t => t.flag.variant);
  return {
    tables: own,
    sites: variants("value"),
    troves: variants("itemCount"),
    items: await gatherFlagged("Item", "magicItem"),
    abilities: await gatherFlagged("Item", "magicAbility")
  };
}

const tableFor = (content, field, variant = "") =>
  content.tables.find(t => t.flag.field === field && (t.flag.variant ?? "") === variant)
  ?? content.tables.find(t => t.flag.field === field && !t.flag.variant);

async function draw(content, field, variant) {
  const table = tableFor(content, field, variant);
  return table ? (await drawResults(table.uuid))[0] ?? null : null;
}

async function total(formula) {
  const f = String(formula ?? "").trim();
  if (!f || !Roll.validate(f)) return 0;
  return Math.max(0, Math.round((await new Roll(f).evaluate()).total));
}

const row = data => ({ id: foundry.utils.randomID(), ...data });

/** One valuable object worth a set amount. */
async function valuable(content, value) {
  // Half the finds are jewelry when there is a table for it.
  const jewelry = tableFor(content, "jewelry") && Math.random() < 0.5;
  const what = resultText(await draw(content, jewelry ? "jewelry" : "object")) || game.i18n.localize("WWN.GM.treasure.valuable");
  const why = resultText(await draw(content, "why"));
  return row({
    kind: "valuable", name: what, detail: why, value,
    data: {
      name: what, type: "gear", img: "icons/svg/item-bag.svg",
      system: { description: why ? `<p>${escapeHtml(why)}</p>` : "", cost: value, encumbrance: 1, quantity: 1 }
    }
  });
}

/** Raise a mundane weapon, armor or shield to a magic one with abilities. */
async function forge(content, category, grade, curses) {
  const type = category === "weapon" ? "weapon" : "armor";
  const pool = (await gatherType(type, ["system.category", `flags.${SYSTEM}.magicItem`]))
    .filter(i => type === "weapon" || (i.system.category === "shield") === (category === "shield"))
    .filter(i => !content.items.some(m => m.uuid === i.uuid));
  // A base type table names the weapon or suit; without one, any will do.
  const named = resultText(await draw(content, `${category}Type`)).toLowerCase();
  const base = pool.find(i => i.name.toLowerCase() === named) ?? pool[Math.floor(Math.random() * pool.length)];
  const data = base && await copyData(base.uuid);
  if (!data) return null;
  // Shields carry abilities instead of a bonus.
  const bonus = category === "shield" ? 0
    : (await total(resultText(await draw(content, category === "weapon" ? "weaponBonus" : "armorBonus", grade)))) || 1;
  const drawn = await total(resultText(await draw(content, `${category}Abilities`, grade)));
  const count = category === "shield" ? Math.max(1, drawn) : drawn;
  const choices = content.abilities.filter(a => a.flag.applies?.includes(category) && !a.flag.curse);
  const abilities = [];
  while (abilities.length < count && choices.length) {
    abilities.push(await fromUuid(choices.splice(Math.floor(Math.random() * choices.length), 1)[0].uuid));
  }
  if (category === "weapon") data.system.magicBonus = bonus;
  if (category === "armor") {
    data.system.ac += bonus;
    // Magic armor is masterwork, so it weighs a point less.
    data.system.encumbrance = Math.max(0, (data.system.encumbrance ?? 0) - 1);
  }
  // "Sword, Long" reads better as "Long Sword" once abilities go in front.
  const plain = data.name.replace(/^([^,]+), ([^,]+)$/, "$2 $1");
  const suffix = bonus ? ` +${bonus}` : "";
  data.name = `${abilities.map(a => a.name).join(" ")} ${plain}${suffix}`.trim();
  data.system.description = `${data.system.description ?? ""}${abilities.map(a =>
    `<p><strong>${escapeHtml(a.name)}.</strong></p>${a.system.description}`).join("")}`;
  foundry.utils.setProperty(data, `flags.${SYSTEM}.magicItem`, { category });
  // One in twenty is cursed. Only the GM is told, so nothing on the item gives it away.
  const drawbacks = content.abilities.filter(a => a.flag.applies?.includes(category) && a.flag.curse);
  const curse = curses && drawbacks.length && Math.random() < 0.05 ? drawbacks[Math.floor(Math.random() * drawbacks.length)] : null;
  return row({ kind: category, name: data.name, detail: "", curse: curse && { name: curse.name, uuid: curse.uuid }, data });
}

/** One magic item of a category, or null when the content has none. */
export async function magicItem(content, category, grade = "Minor", curses = false) {
  const matches = content.items.filter(i => i.flag.category === category && (!i.flag.grade || i.flag.grade === grade));
  if (FORGED.includes(category) && (!matches.length || Math.random() < 0.8)) {
    const made = await forge(content, category, grade, curses);
    if (made) return made;
  }
  const pick = weightedPick(matches);
  const data = pick && await copyData(pick.uuid);
  return data ? row({ kind: category, name: data.name, detail: "", data }) : null;
}

/** A random category, from the item type table when there is one. */
async function randomCategory(content) {
  const result = await draw(content, "itemType");
  const magic = result?.flags?.[SYSTEM]?.magic;
  if (magic) {
    // An entry naming several categories is an even choice between them.
    const options = String(magic.category).split(",").map(c => c.trim());
    return { category: options[Math.floor(Math.random() * options.length)], quantity: (await total(magic.quantity)) || 1 };
  }
  const have = MAGIC_CATEGORIES.filter(c => content.items.some(i => i.flag.category === c));
  return { category: have[Math.floor(Math.random() * have.length)] ?? "weapon", quantity: 1 };
}

/**
 * Generate a trove.
 * @param {object} content  from gatherTreasure
 * @param {object} choice
 * @param {string} choice.site      value table variant
 * @param {string} choice.formula   silver formula, used instead of the site when given
 * @param {string} choice.trove     magic item chance variant
 * @param {string} choice.count     number of magic items, used instead of the trove when given
 * @param {number} choice.share     part of the value held in valuables, 0 to 1
 * @param {string} choice.grade     strength of magic weapons and armor
 * @param {boolean} choice.curses   whether magic weapons and armor may be cursed
 */
export async function generateTreasure(content, { site, formula, trove, count, share, grade, curses }) {
  const silver = await total(formula || resultText(site && await draw(content, "value", site)));
  const pieces = share > 0 && silver > 0 ? await total("1d4") : 0;
  const { coin, values } = splitValue(silver, share, pieces);
  const rows = [];
  for (const v of values) rows.push(await valuable(content, v));
  const items = await total(count || resultText(trove && await draw(content, "itemCount", trove)));
  let missing = 0;
  for (let i = 0; i < Math.min(items, 20); i++) {
    const { category, quantity } = await randomCategory(content);
    for (let n = 0; n < quantity; n++) {
      const item = await magicItem(content, category, grade, curses);
      if (item) rows.push(item);
      else missing++;
    }
  }
  return { coin, rows, missing };
}

/** Whisper the GMs which pieces of a trove are cursed, since the items don't say. */
async function reportCurses(name, rows) {
  const cursed = rows.filter(r => r.curse);
  if (!cursed.length) return;
  const list = cursed.map(r => `<li>${escapeHtml(r.name)}: @UUID[${r.curse.uuid}]{${escapeHtml(r.curse.name)}}</li>`).join("");
  await ChatMessage.create({ flavor: escapeHtml(game.i18n.format("WWN.GM.treasure.cursedIn", { name })), content: `<ul>${list}</ul>`, ...gmOnly() });
}

/**
 * Place a trove: an Item Piles pile when that module is on, otherwise an actor
 * holding the loot.
 * @returns {Promise<{pile:boolean, actor:Actor|null}>}
 */
export async function placeTreasure(name, { coin, rows }) {
  await reportCurses(name, rows);
  const items = rows.map(r => r.data);
  const currency = { cp: 0, sp: coin, gp: 0 };
  const createPile = CONFIG.WWN.createLootPile;
  if (createPile && canvas?.ready) {
    const { x, y } = canvas.stage.pivot;
    const position = canvas.grid.getTopLeftPoint({ x, y });
    const made = await createPile({ name, items, currency, position, sceneId: canvas.scene.id });
    if (made) return { pile: true, actor: null };
  }
  const folder = await ensureFolder("Actor", game.i18n.localize("WWN.GM.folder.treasure"));
  const actor = await CONFIG.Actor.documentClass.create({
    name, type: "npc", img: "icons/svg/chest.svg", folder: folder.id, items, system: { currency },
    prototypeToken: { disposition: CONST.TOKEN_DISPOSITIONS.NEUTRAL, sight: { enabled: false } }
  });
  return { pile: false, actor };
}
