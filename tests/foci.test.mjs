import { describe, expect, it } from "vitest";
import {
  attackAdjustments, dieHardHp, focusSaveBonuses, focusKey, focusLevels, initiativeAdjustments, killingBlow, magicSaveBonus,
  naturalArmor, polymathLevel, skillDice
} from "../module/rules/foci.mjs";
import { armorClass } from "../module/rules/derived.mjs";

describe("foci that change rolls", () => {
  it("keys foci by name", () => {
    expect(focusKey("Sniper’s Eye")).toBe("snipers-eye");
    expect(focusLevels([{ name: "Armsmaster", system: { level: 2 } }, { name: "Alert", system: { level: 1 } }])).toEqual({ armsmaster: 2, alert: 1 });
  });

  it("adds Killing Blow to full Warriors' damage and Shock", () => {
    expect(killingBlow(3, true)).toBe(2);
    expect(killingBlow(3, false)).toBe(0);
    const adj = attackAdjustments({ skill: "stab", level: 5, fullWarrior: true });
    expect(adj).toMatchObject({ damage: 3, shock: 3 });
  });

  it("applies Armsmaster, Deadeye and Shocking Assault", () => {
    const skills = { stab: 2, shoot: 1, punch: -1 };
    expect(attackAdjustments({ foci: { armsmaster: 2 }, skill: "stab", skills })).toMatchObject({ hit: 1, damage: 2, shock: 2, shockAnyAC: true });
    expect(attackAdjustments({ foci: { armsmaster: 2 }, skill: "stab", thrown: true, skills })).toMatchObject({ hit: 1, damage: 2, shockAnyAC: false });
    expect(attackAdjustments({ foci: { deadeye: 1 }, skill: "shoot", skills })).toMatchObject({ damage: 1 });
    expect(attackAdjustments({ foci: { "shocking-assault": 2 }, skill: "punch", skills })).toMatchObject({ shock: 2, shockAnyAC: true });
  });

  it("scales Unarmed Combatant damage and Shock with Punch", () => {
    const adj = attackAdjustments({ foci: { "unarmed-combatant": 1 }, skill: "punch", skills: { punch: 2 } });
    expect(adj.die).toBe("1d10");
    expect(adj.unarmedShock).toEqual({ value: 2, ac: 15 });
  });

  it("gives innate AC for Impervious Defense and Lizardmen", () => {
    expect(armorClass({ armor: null, dexMod: 0, ...naturalArmor({ "impervious-defense": 1 }, 3) })).toBe(17);
    expect(armorClass({ armor: 14, dexMod: 0, ...naturalArmor({ lizardmen: 1 }, 1) })).toBe(15);
    expect(armorClass({ armor: 12, dexMod: 0, ...naturalArmor({ lizardmen: 1 }, 1) })).toBe(13);
  });

  it("rolls extra dice for Specialist and Gifted Chirurgeon and raises Polymath skills", () => {
    expect(skillDice({ specialist: 1 }, "Sneak", ["Sneak"])).toBe("3d6kh2");
    expect(skillDice({ specialist: 2 }, "Sneak", ["Sneak"])).toBe("4d6kh2");
    expect(skillDice({ "gifted-chirurgeon": 1 }, "Heal")).toBe("3d6kh2");
    expect(skillDice({}, "Heal")).toBe("2d6");
    expect(polymathLevel({ polymath: 2 }, -1, false)).toBe(1);
    expect(polymathLevel({ polymath: 2 }, -1, true)).toBe(-1);
  });

  it("handles Alert, magic saves and Die Hard", () => {
    expect(initiativeAdjustments({ alert: 2 })).toEqual({ die: "2d8kh", sideBonus: 1, first: 50 });
    expect(magicSaveBonus({ "origin-dwarf": 1 })).toBe(2);
    expect(dieHardHp({ "die-hard": 1 }, 4)).toBe(8);
    expect(dieHardHp({ "die-hard": 1, "origin-dwarf": 1 }, 2)).toBe(6);
    expect(focusSaveBonuses({ "origin-houri": 1 })).toEqual({ mental: -2 });
  });
});
