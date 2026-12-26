/**
 * Regions the party can travel through (climate, terrain, danger and encounter
 * tables), and which party is on the road.
 */
import { saveSetting, setting } from "./clock.mjs";
import { esc, F, L, postTimeCard } from "./chat.mjs";

export const regions = () => setting("regions") ?? [];
export const regionById = id => regions().find(r => r.id === id) ?? null;

/** The party in use: the chosen one, or the first in the world. */
export function activeParty() {
  const parties = game.actors?.filter(a => a.type === "party") ?? [];
  return parties.find(p => p.uuid === setting("activeParty")) ?? parties[0] ?? null;
}

export const currentRegion = () => regionById(activeParty()?.system.travel.region);

export async function addRegion() {
  const region = {
    id: foundry.utils.randomID(), name: L("WWN.Region.new"), climate: "temperate", terrain: "plains", danger: 8, dayTable: "", nightTable: ""
  };
  await saveSetting("regions", [...regions(), region]);
  return region;
}

export const updateRegion = (id, change) => saveSetting("regions", regions().map(r => (r.id === id ? { ...r, ...change } : r)));
export const deleteRegion = id => saveSetting("regions", regions().filter(r => r.id !== id));

/** Names of the world's tables, plus any compendium table already chosen. */
export function tableChoices(...chosen) {
  const choices = { "": L("WWN.Region.noTable") };
  for (const t of game.tables ?? []) choices[t.uuid] = t.name;
  for (const uuid of chosen) {
    if (uuid && !(uuid in choices)) choices[uuid] = fromUuidSync(uuid)?.name ?? L("WWN.Region.missingTable");
  }
  return choices;
}

/** Draw from a table and describe the result, or "" if there is nothing to draw. */
async function drawEncounter(uuid) {
  const table = uuid ? await fromUuid(uuid).catch(() => null) : null;
  if (!table) return "";
  const { results = [] } = await table.draw({ displayChat: false });
  return results.map(r => {
    if (r.documentUuid) return `@UUID[${r.documentUuid}]{${r.name ?? ""}}`;
    return r.description || r.name || r.text || "";
  }).filter(Boolean).join(", ");
}

/**
 * Roll a wandering encounter check in secret. On a 1 something turns up, drawn
 * from the table when there is one.
 * @returns {Promise<boolean>} whether there is an encounter
 */
export async function encounterCheck({ die, table = "", title, when = "", actor = null, outdoors = false }) {
  if (!die) return false;
  const roll = await new Roll(`1d${die}`).evaluate();
  const hit = roll.total === 1;
  const rolls = [roll];
  const lines = [F(hit ? "WWN.Encounter.yes" : "WWN.Encounter.no", { roll: roll.total, die })];
  if (hit) {
    if (when) lines.push(when);
    lines.push((await drawEncounter(table)) || L("WWN.Encounter.pick"));
    if (outdoors) lines.push(L("WWN.Encounter.outdoors"));
    else {
      const [near, far] = [await new Roll("1d8").evaluate(), await new Roll("2d6").evaluate()];
      rolls.push(near, far);
      lines.push(F("WWN.Encounter.indoors", { near: near.total * 10, far: far.total * 10 }), L("WWN.Encounter.surprise"));
    }
  }
  await postTimeCard({ title: esc(title), lines, secret: true, actor, rolls });
  Hooks.callAll("wwn.encounterCheck", { hit, roll, table });
  return hit;
}
