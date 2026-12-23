/**
 * One-off data fixes run by the active GM when the world loads.
 *
 * Class items copied onto characters before the Deluxe classes had
 * spellsPerLevel and artLevels miss those fields, so level-ups gave no spells
 * or arts. Fill them in from the compendium class each item came from, and
 * grant the picks the character missed on levels already gained.
 */
import { levelUpMagic } from "./rules/builder.mjs";
import { ensureUntrainedSkill } from "./character/untrained.mjs";
import { isLeadGM } from "./lead-window.mjs";

const SYSTEM = "wwn-auto";

/** Picks owed for levels 2..level, as levelUpMagic adds them up. */
export function missedMagic(classes, level) {
  let spells = 0;
  const arts = {};
  for (let l = 2; l <= level; l++) {
    const gained = levelUpMagic(classes, l);
    spells += gained.spells;
    for (const [list, n] of Object.entries(gained.arts)) arts[list] = (arts[list] ?? 0) + n;
  }
  return { spells, arts };
}

async function backfillClassMagic(actor) {
  if (actor.getFlag(SYSTEM, "classMagicBackfilled")) return;
  let changed = false;
  for (const item of actor.items.filter(i => i.type === "class")) {
    const s = item.system;
    if (s.spellsPerLevel || s.artLevels) continue;
    const sourceUuid = item._stats?.compendiumSource;
    const source = sourceUuid ? await fromUuid(sourceUuid).catch(() => null) : null;
    if (!source || (!source.system.spellsPerLevel && !source.system.artLevels)) continue;
    await item.update({ "system.spellsPerLevel": source.system.spellsPerLevel, "system.artLevels": source.system.artLevels });
    changed = true;
  }
  if (changed && actor.system.level > 1) {
    const classes = actor.items.filter(i => i.type === "class").map(c => ({
      name: c.name, spellcaster: c.system.spellcaster, artTradition: c.system.artTradition,
      spellsPerLevel: c.system.spellsPerLevel, artLevels: c.system.artLevels
    }));
    const owed = missedMagic(classes, actor.system.level);
    const adv = actor.system.advancement;
    const artPicks = { ...(adv.artPicks ?? {}) };
    for (const [list, n] of Object.entries(owed.arts)) artPicks[list] = (artPicks[list] ?? 0) + n;
    await actor.update({
      "system.advancement.spellPicks": (adv.spellPicks ?? 0) + owed.spells,
      "system.advancement.artPicks": artPicks
    });
    console.log(`wwn-auto | ${actor.name}: granted ${owed.spells} missed spell pick(s) and art picks`, owed.arts);
  }
  await actor.setFlag(SYSTEM, "classMagicBackfilled", true);
}

export function registerMigrations() {
  Hooks.once("ready", async () => {
    if (!isLeadGM()) return;
    for (const actor of game.actors.filter(a => a.type === "character")) {
      try {
        await ensureUntrainedSkill(actor);
        await backfillClassMagic(actor);
      } catch (err) {
        console.warn(`wwn-auto | class backfill failed for ${actor.name}`, err);
      }
    }
  });
}
