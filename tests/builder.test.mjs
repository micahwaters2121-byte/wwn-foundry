import { describe, expect, it } from "vitest";
import {
  addSkillPick, allocationFromPicks, artOpen, spellClassChoices, trainingChoices, allocationPoints, artPicksByList, bonusSkillOptions, applyStatBonus, classSummary, hitDieBonus, hitPointFormula, levelUpHp,
  parseTableEntry, startingFocusPicks, startingHp, validFocusPicks, validStatAllocation
} from "../module/rules/builder.mjs";
import {
  activeSteps, applyHeroicSkill, artClasses, baseAttributes, finalAttributes, heroicSwapOptions, initialState, pickedEffortSkill, pruneArts,
  removeFocus, resolveSkills, stepErrors, takenAttributes, validClassChoice
} from "../module/builder/state.mjs";

const SKILLS = ["Administer", "Connect", "Exert", "Notice", "Punch", "Shoot", "Sneak", "Stab", "Survive"];
const warrior = { uuid: "w", archetype: "warrior", partial: false, spellcaster: false };
const expert = { uuid: "e", archetype: "expert", partial: false, spellcaster: false };
const mage = { uuid: "m", archetype: "mage", partial: false, spellcaster: true };
const pWarrior = { uuid: "pw", archetype: "warrior", partial: true };
const pExpert = { uuid: "pe", archetype: "expert", partial: true };
const pMage = { uuid: "pm", archetype: "mage", partial: true, spellcaster: true };
const pMage2 = { uuid: "pm2", archetype: "mage", partial: true, spellcaster: true };
const pHealer = { uuid: "ph", archetype: "mage", partial: true, spellcaster: false };

const background = {
  uuid: "bg", name: "Wanderer", freeSkill: "Survive",
  quickSkills: ["Sneak", "Notice"],
  growth: ["+1 Any Stat", "+2 Physical", "+2 Mental", "Exert", "Any Skill", "Survive"],
  learning: ["Any Combat", "Connect", "Exert", "Notice", "Sneak", "Survive", "Any Skill", "Administer"]
};

describe("table entries", () => {
  it("parses stat bonuses", () => {
    expect(parseTableEntry("+1 Any Stat")).toEqual({ type: "stat", amount: 1, pool: "any" });
    expect(parseTableEntry("+2 Physical")).toEqual({ type: "stat", amount: 2, pool: "physical" });
    expect(parseTableEntry("+2 mental")).toEqual({ type: "stat", amount: 2, pool: "mental" });
  });
  it("parses skill choices", () => {
    expect(parseTableEntry("Any Combat")).toEqual({ type: "skill", choose: "combat" });
    expect(parseTableEntry("Any Skill")).toEqual({ type: "skill", choose: "any" });
    expect(parseTableEntry("Notice-0")).toEqual({ type: "skill", name: "Notice" });
  });
});

describe("stat bonuses", () => {
  it("allows a +2 on one or split across two of the pool", () => {
    const b = { amount: 2, pool: "physical" };
    expect(validStatAllocation(b, { str: 2 })).toBe(true);
    expect(validStatAllocation(b, { str: 1, con: 1 })).toBe(true);
    expect(validStatAllocation(b, { str: 1 })).toBe(false);
    expect(validStatAllocation(b, { int: 2 })).toBe(false);
  });
  it("caps at 18", () => {
    expect(applyStatBonus({ str: 17, dex: 10 }, { str: 2 })).toEqual({ str: 18, dex: 10 });
  });
});

describe("skill picks", () => {
  it("goes 0, then 1, then asks for a substitute", () => {
    const m = new Map();
    expect(addSkillPick(m, "Stab")).toEqual({ ok: true, level: 0 });
    expect(addSkillPick(m, "stab-0")).toEqual({ ok: true, level: 1 });
    expect(addSkillPick(m, "Stab")).toEqual({ ok: false });
  });
});

describe("classes", () => {
  it("hit dice: warriors +2, pure mages -1, others +0", () => {
    expect(hitDieBonus([warrior])).toBe(2);
    expect(hitDieBonus([pWarrior, pMage])).toBe(2);
    expect(hitDieBonus([mage])).toBe(-1);
    expect(hitDieBonus([pMage, pMage2])).toBe(-1);
    expect(hitDieBonus([pExpert, pMage])).toBe(0);
    expect(hitDieBonus([expert])).toBe(0);
  });
  it("hit point formula adds Con per die", () => {
    expect(hitPointFormula(1, [warrior], 14)).toBe("1d6 + 3");
    expect(hitPointFormula(3, [warrior], 14)).toBe("3d6 + 9");
    expect(hitPointFormula(1, [mage], 10)).toBe("1d6 - 1");
    expect(hitPointFormula(1, [expert], 10)).toBe("1d6");
    expect(startingHp(-2)).toBe(1);
  });
  it("level-up keeps the higher of the roll or old max + 1", () => {
    expect(levelUpHp(15, 12)).toBe(16);
    expect(levelUpHp(15, 20)).toBe(20);
  });
  it("counts starting spells", () => {
    expect(classSummary([mage]).startingSpells).toBe(4);
    expect(classSummary([pMage, pExpert]).startingSpells).toBe(2);
    expect(classSummary([pMage, pMage2]).startingSpells).toBe(4);
    expect(classSummary([pHealer, pWarrior]).startingSpells).toBe(0);
  });
  it("validates class choice", () => {
    expect(validClassChoice([warrior])).toBe(true);
    expect(validClassChoice([pWarrior])).toBe(false);
    expect(validClassChoice([pWarrior, pExpert])).toBe(true);
    expect(validClassChoice([pMage, pMage2])).toBe(true);
    expect(validClassChoice([pWarrior, { ...pWarrior, uuid: "x" }])).toBe(false);
  });
});

describe("foci", () => {
  it("gives warriors a combat pick and experts a non-combat pick", () => {
    expect(startingFocusPicks([warrior])).toEqual({ any: 1, combat: 1, noncombat: 0 });
    expect(startingFocusPicks([pExpert, pWarrior])).toEqual({ any: 1, combat: 1, noncombat: 1 });
    expect(startingFocusPicks([mage])).toEqual({ any: 1, combat: 0, noncombat: 0 });
  });
  it("checks pick kinds", () => {
    const avail = { any: 1, combat: 1, noncombat: 0 };
    expect(validFocusPicks([{ combat: true, levels: 2 }], avail)).toBe(true);
    expect(validFocusPicks([{ combat: false, levels: 1 }, { combat: true, levels: 1 }], avail)).toBe(true);
    expect(validFocusPicks([{ combat: false, levels: 2 }], avail)).toBe(false);
  });
});

describe("builder state", () => {
  it("rolled attributes with one set to 14", () => {
    const s = initialState();
    s.attributes.rolled = [9, 8, 12, 15, 6, 10];
    s.attributes.fourteen = "str";
    expect(baseAttributes(s.attributes)).toEqual({ str: 14, dex: 8, con: 12, int: 15, wis: 6, cha: 10 });
  });
  it("array must use every value once", () => {
    const s = initialState();
    s.attributes.method = "array";
    s.attributes.assign = { str: 14, dex: 12, con: 11, int: 10, wis: 9, cha: 9 };
    expect(baseAttributes(s.attributes)).toBeNull();
    s.attributes.assign.cha = 7;
    expect(baseAttributes(s.attributes)).not.toBeNull();
  });
  it("applies Growth stat rolls once allocated", () => {
    const s = initialState();
    s.attributes.rolled = [10, 10, 10, 10, 10, 10];
    s.background = background;
    s.skillMethod = "roll";
    s.tableRolls = [{ table: "growth", roll: 2, entry: "+2 Physical" }, { table: "growth", roll: 4, entry: "Exert" }, { table: "learning", roll: 2, entry: "Connect" }];
    expect(stepErrors("background", s)).toContain("WWN.Builder.error.statAlloc");
    s.statAlloc[0] = { str: 1, dex: 1 };
    expect(stepErrors("background", s)).toEqual([]);
    expect(finalAttributes(s)).toMatchObject({ str: 11, dex: 11, con: 10 });
  });
  it("quick skills, a duplicate, and a substitute", () => {
    const s = initialState();
    s.background = { ...background, quickSkills: ["Survive", "Notice"] };
    s.foci = [{ uuid: "f", levels: 1, combat: false, bonusSkill: "Survive" }];
    let r = resolveSkills(s, SKILLS);
    // Survive (free) 0, Survive (quick) 1, Notice 0, focus Survive → substitute, hobby pending.
    expect(r.pending.map(p => p.id)).toEqual(["focus0:sub", "hobby"]);
    s.skillChoices = { "focus0:sub": "Exert", hobby: "Stab" };
    r = resolveSkills(s, SKILLS);
    expect(r.pending).toEqual([]);
    expect(Object.fromEntries(r.skills.map(k => [k.name, k.level]))).toEqual({ Survive: 1, Notice: 0, Exert: 0, Stab: 0 });
  });
  it("Learning picks may not be Any Skill", () => {
    const s = initialState();
    s.background = background;
    s.skillMethod = "pick";
    s.learningPicks = ["1", "6"];
    expect(stepErrors("background", s)).toContain("WWN.Builder.error.learningPicks");
    s.learningPicks = ["0", "1"];
    expect(stepErrors("background", s)).toEqual([]);
    const pending = resolveSkills(s, SKILLS).pending;
    expect(pending[0]).toMatchObject({ id: "learn0", options: ["Punch", "Shoot", "Stab"] });
  });
  it("skips the spell step for non-casters", () => {
    const s = initialState();
    s.classes = [warrior];
    expect(activeSteps(s)).not.toContain("magic");
    s.classes = [mage];
    expect(activeSteps(s)).toContain("magic");
  });
});

describe("class bonus skills", () => {
  it("count as skill picks", () => {
    const s = initialState();
    s.background = { ...background, freeSkill: "Notice", quickSkills: ["Sneak", "Exert"] };
    s.classes = [{ ...mage, bonusSkill: "Magic" }];
    s.skillChoices = { hobby: "Stab" };
    const r = resolveSkills(s, [...SKILLS, "Magic"]);
    expect(r.pending).toEqual([]);
    expect(r.skills.map(k => k.name)).toContain("Magic");
  });
});

describe("focus bonus skill choices", () => {
  const base = () => {
    const s = initialState();
    s.background = { ...background, freeSkill: "Notice", quickSkills: ["Sneak", "Exert"] };
    s.classes = [warrior];
    s.skillChoices = { hobby: "Administer" };
    return s;
  };
  it("asks which of two skills", () => {
    const s = base();
    s.foci = [{ uuid: "f", name: "Shocking Assault", bonusSkill: "Punch or Stab", levels: 1 }];
    expect(resolveSkills(s, SKILLS).pending[0].options).toEqual(["Punch", "Stab"]);
    s.skillChoices.focus0 = "Stab";
    expect(resolveSkills(s, SKILLS).pending).toEqual([]);
  });
  it("offers only combat skills for Any Combat", () => {
    const s = base();
    s.foci = [{ uuid: "f", name: "Close Combatant", bonusSkill: "Any Combat", levels: 1 }];
    expect(resolveSkills(s, SKILLS, ["Punch", "Shoot", "Stab"]).pending[0].options).toEqual(["Punch", "Shoot", "Stab"]);
  });
  it("leaves combat skills and Magic out of Any Non-combat", () => {
    const s = base();
    s.foci = [{ uuid: "f", name: "Specialist", bonusSkill: "Any Non-combat", levels: 1 }];
    const options = resolveSkills(s, [...SKILLS, "Magic"], ["Punch", "Shoot", "Stab"]).pending[0].options;
    expect(options).not.toContain("Magic");
    expect(options).not.toContain("Stab");
    expect(options).toContain("Survive");
  });
});

describe("starting arts", () => {
  const healer = { ...pHealer, name: "Partial Healer", grantedArts: "Healing Touch", artPicks: 1 };
  it("adds the Magic step for art-only classes", () => {
    const s = initialState();
    s.classes = [healer, pWarrior];
    expect(activeSteps(s)).toContain("magic");
    expect(classSummary(s.classes).grantedArts).toEqual(["Healing Touch"]);
  });
  it("requires the picked arts", () => {
    const s = initialState();
    s.classes = [healer, pWarrior];
    expect(stepErrors("magic", s)).toContain("WWN.Builder.error.arts");
    s.arts = [{ uuid: "a", name: "Purge Ailment", list: "healer" }];
    expect(stepErrors("magic", s)).toEqual([]);
  });
  it("needs no more arts than the list holds", () => {
    const s = initialState();
    s.classes = [healer, pWarrior];
    expect(stepErrors("magic", s, { artsAvailable: { healer: 0 } })).toEqual([]);
  });
  it("gives each partial class its own pick", () => {
    const s = initialState();
    const elementalist = { ...pMage, name: "Partial Elementalist", grantedArts: "Elemental Sparks", artPicks: 1 };
    s.classes = [healer, elementalist];
    expect(artPicksByList(s.classes)).toEqual({ healer: 1, elementalist: 1 });
    s.arts = [{ uuid: "e1", list: "elementalist" }, { uuid: "e2", list: "elementalist" }];
    expect(stepErrors("magic", s)).toContain("WWN.Builder.error.arts");
    s.arts = [{ uuid: "e1", list: "elementalist" }, { uuid: "h1", list: "healer" }];
    expect(stepErrors("magic", s, { spellsAvailable: 0 })).toEqual([]);
  });
});

describe("bonusSkillOptions", () => {
  it("is null for a single skill", () => expect(bonusSkillOptions("Notice", SKILLS)).toBeNull());
  it("splits X or Y", () => expect(bonusSkillOptions("Punch or Stab", SKILLS)).toEqual(["Punch", "Stab"]));
  it("lists non-combat skills", () => {
    const o = bonusSkillOptions("Any Non-combat", [...SKILLS, "Magic"]);
    expect(o).toContain("Notice");
    expect(o).not.toContain("Magic");
    expect(o).not.toContain("Shoot");
  });
});

describe("stat bonus dropdowns", () => {
  it("lists one entry per point", () => {
    expect(allocationPoints(2, { str: 1, dex: 1 })).toEqual(["str", "dex"]);
    expect(allocationPoints(2, { con: 2 })).toEqual(["con", "con"]);
    expect(allocationPoints(2, {})).toEqual(["", ""]);
  });
  it("turns picks back into an allocation", () => {
    expect(allocationFromPicks(["str", "str"])).toEqual({ str: 2 });
    expect(allocationFromPicks(["str", ""])).toEqual({ str: 1 });
    expect(validStatAllocation({ amount: 2, pool: "physical" }, allocationFromPicks(["str", "con"]))).toBe(true);
  });
});

describe("heroic builds and origin modifiers", async () => {
  const { initialState, stepErrors, focusModifierPending, finalModifiers } = await import("../module/builder/state.mjs");
  it("checks heroic class choices and the Adventurer's Fray", () => {
    const s = initialState();
    s.heroic = "adventurer";
    s.classes = [{ uuid: "w", archetype: "warrior", partial: false }, { uuid: "e", archetype: "expert", partial: true }];
    expect(stepErrors("class", s)).toEqual(["WWN.Builder.error.heroicFray"]);
    s.heroicFray = "expert";
    expect(stepErrors("class", s)).toEqual([]);
    s.heroicFray = "mage";
    expect(stepErrors("class", s)).toEqual(["WWN.Builder.error.heroicFray"]);
  });
  it("waits for a pick on a two-option modifier and then applies it", () => {
    const focus = { modifiers: [{ options: "con", value: 1, limit: 2 }, { options: "dex, cha", value: -1, limit: -2 }], modChoices: [] };
    expect(focusModifierPending(focus)).toBe(true);
    focus.modChoices = ["", "cha"];
    expect(focusModifierPending(focus)).toBe(false);
    const s = initialState();
    s.attributes = { method: "array", assign: { str: 14, dex: 12, con: 11, int: 10, wis: 9, cha: 7 } };
    s.foci = [focus];
    expect(finalModifiers(s)).toMatchObject({ str: 1, con: 1, cha: -2 });
  });
});

describe("classes with their own hit dice and casting", () => {
  it("keeps a plain 1d6 beside a Partial Warrior, or a floor of 1d6 beside a Mage", () => {
    expect(hitDieBonus([pWarrior, { ...pMage, plainHitDie: true }])).toBe(0);
    expect(hitDieBonus([warrior, { ...pMage, plainHitDie: true }])).toBe(2);
    expect(hitDieBonus([pMage, { ...pHealer, plainHitDie: true }])).toBe(-1);
    expect(hitDieBonus([pMage, { ...pHealer, hitDieFloor: true }])).toBe(0);
    expect(hitDieBonus([pWarrior, { ...pHealer, hitDieFloor: true }])).toBe(2);
  });
  it("never pairs spell points with another caster", () => {
    const points = { ...pMage2, casting: "points" };
    expect(validClassChoice([points, pMage])).toBe(false);
    expect(validClassChoice([points, pHealer])).toBe(true);
    expect(validClassChoice([points, pWarrior])).toBe(true);
  });
  it("sets Effort by the skill picked, even when that pick is swapped for another", () => {
    const s = initialState();
    s.classes = [{ ...pHealer, bonusSkill: "Exert or Know", effortFromBonus: true }, pWarrior];
    s.skillChoices = { class0: "Know", "class0:sub": "Sneak" };
    expect(pickedEffortSkill(s, 0)).toBe("Know");
    expect(pickedEffortSkill(s, 1)).toBe("");
  });
  it("asks two partial Mages which class to learn from", () => {
    const a = { ...pMage, spellsPerLevel: 2 };
    expect(spellClassChoices([a, { ...pMage2, spellsPerLevel: 1 }])).toHaveLength(2);
    expect(spellClassChoices([a, pHealer])).toEqual([]);
    expect(spellClassChoices([{ ...mage, spellsPerLevel: 2 }, a])).toEqual([]);
  });
});

describe("skill choices", () => {
  it("stay on show with what was picked", () => {
    const s = initialState();
    s.skillChoices = { hobby: "Stab" };
    expect(resolveSkills(s, SKILLS)).toMatchObject({ pending: [], choices: [{ id: "hobby", chosen: "Stab" }] });
  });
  it("never swap a focus's skill for Magic", () => {
    const s = initialState();
    s.background = { ...background, quickSkills: ["Survive"] };
    s.foci = [{ uuid: "f", levels: 1, bonusSkill: "Survive" }];
    const [sub, hobby] = resolveSkills(s, [...SKILLS, "Magic"]).choices;
    expect(sub.id).toBe("focus0:sub");
    expect(sub.options).not.toContain("Magic");
    expect(hobby.options).toContain("Magic");
  });
  it("move levels out of the heroic skill when asked", () => {
    const skills = [{ name: "Sneak", level: 1 }, { name: "Stab", level: 0 }];
    const all = [...SKILLS, "Magic"];
    const options = heroicSwapOptions(skills, "Sneak", all);
    expect(options).toContain("Connect");
    for (const no of ["Sneak", "Stab", "Punch", "Magic"]) expect(options).not.toContain(no);
    expect(heroicSwapOptions(skills, "Connect", all)).toEqual([]);
    expect(applyHeroicSkill(skills, { heroicSkill: "Sneak", heroicSwap: "Connect" }, all))
      .toEqual([{ name: "Stab", level: 0 }, { name: "Connect", level: 1 }, { name: "Sneak", level: 4 }]);
    expect(applyHeroicSkill(skills, { heroicSkill: "Sneak", heroicSwap: "" }, all)).toEqual([{ name: "Stab", level: 0 }, { name: "Sneak", level: 4 }]);
  });
});

describe("foci taken more than once", () => {
  const spec = { uuid: "sp", name: "Specialist", bonusSkill: "Any Non-combat", levels: 1, repeatable: true };
  it("need another skill each time", () => {
    const s = initialState();
    s.foci = [{ ...spec }, { ...spec }];
    s.skillChoices = { focus0: "Notice", focus1: "Notice" };
    expect(resolveSkills(s, SKILLS).pending.map(p => p.id)).toEqual(["focus1", "hobby"]);
  });
  it("need another attribute each time", () => {
    const s = initialState();
    s.attributes = { method: "array", assign: { str: 14, dex: 12, con: 11, int: 10, wis: 9, cha: 7 } };
    s.classes = [warrior];
    const f = { uuid: "d", levels: 1, repeatable: true, modifiers: [{ options: "any", value: 1, limit: 3 }] };
    s.foci = [{ ...f, modChoices: ["str"] }, { ...f, modChoices: ["str"] }];
    expect(takenAttributes(s, 1)).toEqual(["str"]);
    expect(stepErrors("foci", s)).toContain("WWN.Builder.error.focusModifier");
    s.foci[1].modChoices = ["dex"];
    expect(stepErrors("foci", s)).not.toContain("WWN.Builder.error.focusModifier");
  });
  it("keep their own picks when one is removed", () => {
    const s = initialState();
    s.foci = [{ ...spec }, { ...spec }];
    s.skillChoices = { focus0: "Notice", "focus0:sub": "Stab", focus1: "Sneak", hobby: "Exert" };
    removeFocus(s, 0);
    expect(s.skillChoices).toEqual({ focus0: "Sneak", hobby: "Exert" });
  });
});

describe("arts", () => {
  it("wait for their level and the arts they build on", () => {
    const art = { system: { minLevel: 3, requiresArt: "Spark, Flame" } };
    expect(artOpen(art, { level: 3, known: ["Spark (Elementalist)", "Flame"] })).toBe(true);
    expect(artOpen(art, { level: 2, known: ["Spark", "Flame"] })).toBe(false);
    expect(artOpen(art, { level: 3, known: ["Spark"] })).toBe(false);
    expect(artOpen({ system: {} })).toBe(true);
  });
  it("go when the art they build on is unpicked", () => {
    const s = initialState();
    s.arts = [{ name: "Flame", requiresArt: "Spark" }, { name: "Blaze", requiresArt: "Flame" }, { name: "Mist" }];
    pruneArts(s);
    expect(s.arts.map(a => a.name)).toEqual(["Mist"]);
  });
});

describe("a tradition learned from a focus", () => {
  const all = [
    { uuid: "1", name: "High Mage", spellcaster: true, partial: false }, { uuid: "2", name: "Partial High Mage", spellcaster: true, partial: true },
    { uuid: "3", name: "Partial Necromancer", spellcaster: true, partial: true, artPicks: 1 }, { uuid: "4", name: "Partial Healer", partial: true }
  ];
  it("matches the size of the character's own class", () => {
    expect(trainingChoices(all, [{ name: "Partial Channeler", spellcaster: true, partial: true, casting: "points" }]).map(c => c.uuid)).toEqual(["2", "3"]);
    expect(trainingChoices(all, [{ name: "Channeler", spellcaster: true, partial: false }]).map(c => c.uuid)).toEqual(["1"]);
    expect(trainingChoices(all, [all[1]]).map(c => c.uuid)).toEqual(["3"]);
  });
  it("brings its first-level arts, but no extra spells", () => {
    const s = initialState();
    s.classes = [{ ...mage, spellcaster: true }];
    s.foci = [{ uuid: "f", levels: 1, grantsTradition: true, training: null }];
    expect(stepErrors("foci", s)).toContain("WWN.Builder.error.focusTradition");
    s.foci[0].training = all[2];
    expect(artPicksByList(artClasses(s))).toEqual({ necromancer: 1 });
    s.spells = Array(4).fill({});
    expect(stepErrors("magic", s)).toEqual(["WWN.Builder.error.arts"]);
    s.arts = [{ uuid: "n", list: "necromancer" }];
    expect(stepErrors("magic", s)).toEqual([]);
  });
});
