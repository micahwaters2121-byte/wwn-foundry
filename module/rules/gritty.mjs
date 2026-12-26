/** Optional rules for grittier or lower-magic games, with no Foundry dependency. */
import { artList } from "./builder.mjs";
import { saveSucceeds } from "./checks.mjs";
import { focusKey } from "./foci.mjs";

/** Difficulty for a physician treating lasting injuries. */
export const PHYSICIAN_DIFFICULTY = 10;
/** Strain a night removes when more things cause it. */
export const MORE_STRAIN_RECOVERY = 3;

/**
 * Slow Healing: what a stabilized character faces, by how many of their three
 * Physical saves they made.
 * @returns {{strain:number, frail:"week"|"month"|null, dies:boolean}}
 */
export function slowHealingOutcome(saves) {
  if (saves <= 0) return { strain: 0, frail: null, dies: true };
  if (saves >= 3) return { strain: 0, frail: "week", dies: false };
  return { strain: 3 - saves, frail: "month", dies: false };
}

/** How many d20s meet a save target. */
export function savesMade(rolls, target) {
  return rolls.filter(r => saveSucceeds(r, target)).length;
}

export const MAGIC_LEVELS = ["normal", "low", "none"];
/** Foci that are magic whatever else is going on. Others are the GM's call. */
const MAGIC_FOCI = ["nullifier", "lucky", "spirit-familiar", "xenoblooded"];

/** Whether a class fits the world's magic: low has no full Mages and no Healers, none has no Mages at all. */
export function classFitsMagic(cls, level = "normal") {
  const { archetype, partial } = cls.system;
  if (level === "normal" || archetype !== "mage") return true;
  return level === "low" && partial && artList({ name: cls.name, artTradition: cls.system.artTradition }) !== "healer";
}

/** Whether a focus fits the world's magic. Only a world with none leaves out the magical ones. */
export function focusFitsMagic(focus, level = "normal") {
  return level !== "none" || (focus.system.requires !== "mage" && !MAGIC_FOCI.includes(focusKey(focus.name)));
}

/**
 * Slow Magic: whether casting takes a Main Action, and so lands a round later.
 * Spells say in their text when they are cast faster.
 */
export function castsSlowly(description) {
  const text = String(description ?? "").replace(/<[^>]*>/g, " ");
  return !/\bcast as an (?:Instant|On Turn) action/i.test(text);
}
