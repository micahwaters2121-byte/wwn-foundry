/**
 * Builder state and the rules that turn it into a character. Kept free of
 * Foundry APIs so it can be tested; the application only stores and renders it.
 */
import {
  ATTRIBUTE_ORDER, STANDARD_ARRAY, addSkillPick, applyStatBonus, classSummary,
  artList, artPicksByList, bonusSkillOptions, parseTableEntry, skillKey, startingFocusPicks, substituteChoices, validFocusPicks, validStatAllocation,
  silverAfterShopping
} from "../rules/builder.mjs";
import { applyModifierChanges, attributeModifier, modifierOptions, raiseScores, resolveModifierEntries } from "../rules/attributes.mjs";
import { canTakeFocus, focusBonusSkill } from "../rules/foci.mjs";
import { frayKinds, validHeroicClasses } from "../rules/heroic.mjs";

export const STEPS = ["attributes", "background", "class", "foci", "skills", "magic", "finish"];

export function initialState() {
  return {
    step: "attributes",
    attributes: { method: "roll", rolled: null, fourteen: "", assign: {} },
    background: null,
    skillMethod: "quick",
    learningPicks: ["", ""],
    tableRolls: [],
    statAlloc: {},
    classes: [],
    // Heroic class kind ("" for an ordinary character), its Fray, and the Heroic Expert's skill.
    heroic: "",
    heroicFray: "",
    heroicSkill: "",
    foci: [],
    skillChoices: {},
    spells: [],
    arts: [],
    hp: null,
    silver: null,
    gearMethod: "package",
    packageUuid: "",
    cart: [],
    name: "",
    goal: ""
  };
}

/** Base scores before any Growth table bonuses. Null if not finished. */
export function baseAttributes(attrs) {
  if (attrs.method === "roll") {
    if (!attrs.rolled) return null;
    const scores = Object.fromEntries(ATTRIBUTE_ORDER.map((k, i) => [k, attrs.rolled[i]]));
    if (attrs.fourteen) scores[attrs.fourteen] = 14;
    return scores;
  }
  const values = ATTRIBUTE_ORDER.map(k => Number(attrs.assign[k]));
  const sorted = [...values].sort((a, b) => b - a);
  if (sorted.some((v, i) => v !== STANDARD_ARRAY[i])) return null;
  return Object.fromEntries(ATTRIBUTE_ORDER.map((k, i) => [k, values[i]]));
}

/** Growth table stat results rolled so far, with their roll index. */
export function statResults(state) {
  if (state.skillMethod !== "roll") return [];
  return state.tableRolls
    .map((r, index) => ({ index, ...r, parsed: parseTableEntry(r.entry) }))
    .filter(r => r.parsed.type === "stat");
}

/** Final attribute scores including every valid Growth allocation and foci that raise a score. */
export function finalAttributes(state) {
  let scores = baseAttributes(state.attributes);
  if (!scores) return null;
  for (const r of statResults(state)) {
    const alloc = state.statAlloc[r.index] ?? {};
    if (validStatAllocation(r.parsed, alloc)) scores = applyStatBonus(scores, alloc);
  }
  for (const f of state.foci ?? []) scores = raiseScores(scores, f.modifiers, f.modChoices);
  return scores;
}

/** Split "Stab or Shoot" style entries into a list of options. */
function entryToSlot(id, source, text) {
  const parsed = parseTableEntry(text);
  if (parsed.type !== "skill") return null;
  if (parsed.choose) return { id, source, choose: parsed.choose };
  const options = parsed.name.split(/\s+or\s+|\s*\/\s*/i).map(s => s.trim()).filter(Boolean);
  if (options.length > 1) return { id, source, choose: "list", options };
  return { id, source, fixed: parsed.name };
}

/** Every skill pick the character gets, in the order the rules apply them. */
export function skillSlots(state) {
  const slots = [];
  const bg = state.background;
  if (bg?.freeSkill) slots.push(entryToSlot("free", "free", bg.freeSkill));
  if (bg && state.skillMethod === "quick") {
    bg.quickSkills.filter(Boolean).forEach((s, i) => slots.push(entryToSlot(`quick${i}`, "quick", s)));
  }
  if (bg && state.skillMethod === "pick") {
    state.learningPicks.forEach((idx, i) => {
      if (idx === "" || idx === null || idx === undefined) return;
      slots.push(entryToSlot(`learn${i}`, "learning", bg.learning[Number(idx)]));
    });
  }
  if (bg && state.skillMethod === "roll") {
    state.tableRolls.forEach((r, i) => {
      const slot = entryToSlot(`roll${i}`, r.table, r.entry);
      if (slot) slots.push(slot);
    });
  }
  // A bonus skill field may list several grants separated by ";" (e.g. "Know; Magic").
  const grants = text => String(text ?? "").split(";").map(t => t.trim()).filter(Boolean);
  state.classes.forEach((c, i) => {
    grants(c.bonusSkill).forEach((g, j) => slots.push(entryToSlot(j ? `class${i}-${j}` : `class${i}`, "class", g)));
  });
  state.foci.forEach((f, i) => {
    grants(focusBonusSkill(f, state.classes)).forEach((g, j) => slots.push(entryToSlot(j ? `focus${i}-${j}` : `focus${i}`, "focus", g)));
  });
  slots.push({ id: "hobby", source: "hobby", choose: "any" });
  return slots.filter(Boolean);
}

function optionsFor(slot, allSkills, combatSkills) {
  if (slot.choose === "combat") return combatSkills;
  if (slot.choose === "noncombat") {
    const excluded = new Set([...combatSkills, "Magic"].map(skillKey));
    return allSkills.filter(s => !excluded.has(skillKey(s)));
  }
  if (slot.choose === "nonmagic") return bonusSkillOptions("Any but Magic", allSkills);
  if (slot.choose === "list") return slot.options;
  return allSkills;
}

/**
 * Apply every slot. Returns the resulting skills and the choices still needed.
 * A pick that would raise a skill past level-1 asks for a substitute.
 */
export function resolveSkills(state, allSkills, combatSkills = ["Punch", "Shoot", "Stab"]) {
  const skills = new Map();
  const pending = [];
  for (const slot of skillSlots(state)) {
    let name = slot.fixed;
    if (!name) {
      const chosen = state.skillChoices[slot.id];
      const options = optionsFor(slot, allSkills, combatSkills);
      if (!chosen || !options.some(o => skillKey(o) === skillKey(chosen))) {
        pending.push({ id: slot.id, source: slot.source, options, chosen: chosen ?? "" });
        continue;
      }
      name = chosen;
    }
    if (addSkillPick(skills, name).ok) continue;
    const subId = `${slot.id}:sub`;
    const options = substituteChoices(skills, allSkills);
    const chosen = state.skillChoices[subId];
    if (chosen && options.some(o => skillKey(o) === skillKey(chosen)) && addSkillPick(skills, chosen).ok) continue;
    pending.push({ id: subId, source: slot.source, replaces: name, options, chosen: "" });
  }
  return { skills: [...skills.values()], pending };
}

/** Problems that stop the player leaving a step. Empty when the step is done. */
export function stepErrors(step, state, ctx = {}) {
  const { allSkills = [], spellsAvailable = Infinity, artsAvailable = {}, magicLevel = "normal" } = ctx;
  const errors = [];
  switch (step) {
    case "attributes":
      if (!baseAttributes(state.attributes)) errors.push("WWN.Builder.error.attributes");
      break;
    case "background": {
      if (!state.background) { errors.push("WWN.Builder.error.background"); break; }
      if (state.skillMethod === "pick") {
        const picks = state.learningPicks.filter(p => p !== "" && p !== null && p !== undefined);
        const anySkill = picks.some(p => parseTableEntry(state.background.learning[Number(p)]).choose === "any");
        if (picks.length !== 2 || anySkill) errors.push("WWN.Builder.error.learningPicks");
      }
      if (state.skillMethod === "roll") {
        if (state.tableRolls.length !== 3) errors.push("WWN.Builder.error.tableRolls");
        for (const r of statResults(state)) {
          if (!validStatAllocation(r.parsed, state.statAlloc[r.index] ?? {})) {
            errors.push("WWN.Builder.error.statAlloc");
            break;
          }
        }
      }
      break;
    }
    case "class":
      if (state.heroic ? !validHeroicClasses(state.heroic, state.classes) : !validClassChoice(state.classes, { magicLevel })) {
        errors.push(state.heroic ? "WWN.Builder.error.heroicClass" : "WWN.Builder.error.class");
      } else if (state.heroic && !heroicFrayChoice(state)) errors.push("WWN.Builder.error.heroicFray");
      break;
    case "foci": {
      const available = startingFocusPicks(state.classes, { heroic: state.heroic });
      const spent = state.foci.reduce((n, f) => n + f.levels, 0);
      const total = available.any + available.combat + available.noncombat;
      if (spent !== total || !validFocusPicks(state.foci, available)) errors.push("WWN.Builder.error.foci");
      if (state.foci.some(f => !canTakeFocus({ system: f }, { classes: state.classes, foci: state.foci.filter(o => o !== f) }))) errors.push("WWN.Builder.error.focusLimit");
      if (state.foci.some(f => focusModifierPending(f))) errors.push("WWN.Builder.error.focusModifier");
      break;
    }
    case "skills":
      if (resolveSkills(state, allSkills).pending.length) errors.push("WWN.Builder.error.skills");
      if (state.heroic === "expert" && !state.heroicSkill) errors.push("WWN.Builder.error.heroicSkill");
      break;
    case "magic": {
      const need = Math.min(classSummary(state.classes).startingSpells, spellsAvailable);
      if (state.spells.length !== need) errors.push("WWN.Builder.error.spells");
      // Each class picks its own arts from its own list (artsAvailable: list → how many exist).
      for (const [list, picks] of Object.entries(artPicksByList(state.classes))) {
        const need = Math.min(picks, artsAvailable[list] ?? Infinity);
        const have = (state.arts ?? []).filter(a => a.list === list).length;
        if (have !== need) { errors.push("WWN.Builder.error.arts"); break; }
      }
      break;
    }
    case "finish":
      if (state.hp === null) errors.push("WWN.Builder.error.hp");
      if (!state.name.trim()) errors.push("WWN.Builder.error.name");
      if (state.gearMethod === "package" && ctx.packagesAvailable && !state.packageUuid) errors.push("WWN.Builder.error.package");
      if (state.gearMethod === "silver" && state.silver !== null && !silverAfterShopping(state.silver, state.cart).affordable) errors.push("WWN.Builder.error.cart");
      break;
  }
  return errors;
}

/**
 * One full class, or two partial classes. Two of the same archetype may pair up
 * when they are Mages (unless magic is scarce) or when one of them lacks the
 * archetype's usual benefits. Some classes refuse to pair with an archetype.
 */
export function validClassChoice(classes, { magicLevel = "normal" } = {}) {
  if (classes.length === 1) return !classes[0].partial;
  if (classes.length !== 2) return false;
  const [a, b] = classes;
  if (!a.partial || !b.partial) return false;
  if ((a.excludes && a.excludes === b.archetype) || (b.excludes && b.excludes === a.archetype)) return false;
  if (a.archetype !== b.archetype) return true;
  if (a.archetype === "mage") return a.uuid !== b.uuid && magicLevel === "normal";
  return artList(a) !== artList(b) && (a.perks === false || b.perks === false);
}

/** Steps that apply to this character (Magic only for spellcasters). */
export function activeSteps(state) {
  const summary = classSummary(state.classes);
  const magic = summary.startingSpells > 0 || summary.startingArts > 0 || summary.grantedArts.length > 0;
  return STEPS.filter(s => s !== "magic" || magic);
}

/** The Fray a heroic build uses: fixed for Warrior, Expert and Mage; an Adventurer's pick. Null if unpicked. */
export function heroicFrayChoice(state) {
  const kinds = frayKinds(state.heroic, state.classes);
  if (state.heroic !== "adventurer") return kinds[0] ?? null;
  return kinds.includes(state.heroicFray) ? state.heroicFray : null;
}

/** Whether a picked focus still needs an attribute chosen for one of its modifier changes. */
export function focusModifierPending(focus) {
  return (focus.modifiers ?? []).some((e, i) => {
    if (e.optional) return false;
    const options = modifierOptions(e.options);
    return options.length > 1 && !options.includes(focus.modChoices?.[i]);
  });
}

/** Attribute modifiers after Growth bonuses and the picked foci's modifier changes. */
export function finalModifiers(state) {
  const scores = finalAttributes(state);
  if (!scores) return null;
  const base = Object.fromEntries(Object.entries(scores).map(([k, v]) => [k, attributeModifier(v)]));
  const changes = state.foci.flatMap(f => resolveModifierEntries(f.modifiers, f.modChoices, f.levels));
  return applyModifierChanges(base, changes);
}
