import { int, pool, str } from "./fields.mjs";
import { characterToolsSchema } from "../character/data.mjs";
import { classEffortMax, effortAvailable, effortPoolKey, effortPools } from "../rules/checks.mjs";
import { applyModifierChanges, resolveModifierEntries } from "../rules/attributes.mjs";
import { focusLevels, focusSaveBonuses, naturalArmor } from "../rules/foci.mjs";
import {
  activeRules, armorRuleBonus, effectiveSkill, gearStrength, isWeightless, ruleTotal, saveRuleBonuses
} from "../rules/effects.mjs";
import { characterCasting } from "../rules/spellcasting.mjs";
import {
  ATTRIBUTE_KEYS, armorClass, attributeModifiers, baseAttackBonus, coinEncumbrance,
  encumbrance, itemEncumbrance, savingThrows, systemStrainMax
} from "../rules/derived.mjs";

const { BooleanField, SchemaField, HTMLField, ObjectField } = foundry.data.fields;

const attribute = () => new SchemaField({ value: int(10, { min: 3, max: 18 }) });
const saveBonus = () => int(0);

/** Data model for player characters. */
export class CharacterData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      attributes: new SchemaField(Object.fromEntries(ATTRIBUTE_KEYS.map(k => [k, attribute()]))),
      level: int(1, { min: 1, max: 10 }),
      xp: int(0, { min: 0 }),
      hp: pool(1, 1),
      strain: new SchemaField({ value: int(0, { min: 0 }) }),
      effort: new SchemaField({
        max: int(0, { min: 0 }),
        scene: int(0, { min: 0 }),
        day: int(0, { min: 0 }),
        indefinite: int(0, { min: 0 }),
        // Committed Effort per tradition pool: { "high-mage": {scene, day, indefinite}, ... }.
        // The fields above are the hand-set pool, used only when no class grants Effort.
        pools: new ObjectField()
      }),
      // Legates (Deluxe p.358): an optional rule, switched on in the world settings.
      legate: new SchemaField({
        active: new BooleanField({ initial: false }),
        xp: int(0, { min: 0 }),
        effort: int(2, { min: 0 }),
        // Writs still to pick for free (two for a novice Legate).
        writPicks: int(0, { min: 0 })
      }),
      // Heroic Determination is once per scene.
      heroicDetermination: new BooleanField({ initial: false }),
      frail: new BooleanField({ initial: false }),
      // Spells cast since the last night's rest.
      spellsCast: int(0, { min: 0 }),
      advancement: new SchemaField({
        skillPoints: int(0, { min: 0 }),
        expertPoints: int(0, { min: 0 }),
        attributeBoosts: int(0, { min: 0, max: 5 }),
        focusPicks: int(0, { min: 0 }),
        spellPicks: int(0, { min: 0 }),
        // Art picks owed, per art list.
        artPicks: new ObjectField(),
        // Spell picks tied to one class's lists, per art list: two partial Mages learn from one a level.
        spellClasses: new ObjectField()
      }),
      bonuses: new SchemaField({
        ac: int(0),
        attack: int(0),
        saves: new SchemaField({
          physical: saveBonus(), evasion: saveBonus(), mental: saveBonus(), luck: saveBonus()
        })
      }),
      currency: new SchemaField({ cp: int(0, { min: 0 }), sp: int(0, { min: 0 }), gp: int(0, { min: 0 }) }),
      details: new SchemaField({
        background: str(),
        origin: str(),
        goal: str(),
        biography: new HTMLField({ required: true, blank: true })
      }),
      ...characterToolsSchema()
    };
  }

  prepareDerivedData() {
    const items = this.parent?.items ?? [];
    const ofType = type => items.filter(i => i.type === type);
    // Changes that owned items make as data (rules/effects.mjs).
    const rules = this.rules = activeRules(items, this.level);
    // The "score" rule is for lasting harm such as a wound: it lasts as long as the item does.
    const scores = Object.fromEntries(ATTRIBUTE_KEYS.map(k => [k,
      Math.max(1, this.attributes[k].value + ruleTotal(rules, "score", t => t.trim().toLowerCase() === k))]));

    // Origin foci change attribute modifiers, not scores (p.311).
    const changes = ofType("focus").flatMap(f => resolveModifierEntries(f.system.modifiers, f.system.modChoices, f.system.level));
    const baseMods = attributeModifiers(scores);
    const mods = applyModifierChanges(baseMods, changes);
    for (const k of ATTRIBUTE_KEYS) {
      this.attributes[k].mod = mods[k];
      this.attributes[k].modChange = mods[k] - baseMods[k];
    }

    // Foci by key and level, for the foci that change rolls (rules/foci.mjs).
    this.foci = focusLevels(ofType("focus"));
    this.fullWarrior = ofType("class").some(c => c.system.archetype === "warrior" && !c.system.partial);
    this.fullExpert = ofType("class").some(c => c.system.archetype === "expert" && !c.system.partial);

    // Heroic classes (an optional rule): the heroic item, its kind and the Heroic Resilience HP.
    const heroic = ofType("heroic")[0];
    this.heroic = heroic ? { kind: heroic.system.kind, fray: heroic.system.fray || (heroic.system.kind === "adventurer" ? "" : heroic.system.kind), id: heroic.id } : null;

    const fociSaves = focusSaveBonuses(this.foci);
    const ruleSaves = saveRuleBonuses(rules);
    this.saves = savingThrows(this.level, mods, Object.fromEntries(Object.keys(ruleSaves).map(k => [
      k, (this.bonuses.saves[k] ?? 0) + (fociSaves[k] ?? 0) + ruleSaves[k]
    ])));
    this.strain.max = systemStrainMax(scores.con, ruleTotal(rules, "strainMax"));
    // Strain that rest never removes.
    this.strain.permanent = ruleTotal(rules, "strainPermanent");
    // Effort: one pool per tradition (p.63), plus Legate Effort. With none of those,
    // the hand-set pool on the sheet stands.
    const skillLevel = name => {
      const skill = items.find(i => i.type === "skill" && i.name.toLowerCase() === name.toLowerCase());
      return skill ? effectiveSkill(rules, name, skill.system.level) : -1;
    };
    const sources = ofType("class").filter(c => c.system.effortSkill).map(c => {
      const label = c.system.artTradition || c.name.replace(/^Partial\s+/i, "");
      return {
        key: effortPoolKey(label),
        label,
        max: classEffortMax({
          base: c.system.effortBase,
          skillLevel: skillLevel(c.system.effortSkill),
          mods,
          attributes: c.system.effortAttributes.split(",").map(a => a.trim().toLowerCase()).filter(a => a in mods)
        })
      };
    });
    // A tradition learned from a focus: maximum Effort is the Magic skill, at least 1.
    for (const { system } of ofType("focus")) {
      if (!system.grantsTradition || !system.tradition) continue;
      sources.push({ key: effortPoolKey(system.tradition), label: system.tradition, max: Math.max(1, skillLevel("Magic")) });
    }
    if (this.legate.active) sources.push({ key: "legate", label: "Legate", max: this.legate.effort });
    this.effort.auto = sources.length > 0;
    if (sources.length) {
      this.effortPools = effortPools(sources, this.effort.pools);
      this.effort.max = this.effortPools.reduce((n, p) => n + p.max, 0);
      this.effort.available = this.effortPools.reduce((n, p) => n + p.available, 0);
      // Totals across pools, for summaries such as the token HUD (stored values stay in system.effort.pools).
      for (const d of ["scene", "day", "indefinite"]) this.effort[d] = this.effortPools.reduce((n, p) => n + p[d], 0);
    } else {
      this.effort.available = effortAvailable(this.effort);
      this.effortPools = this.effort.max > 0 ? [{
        key: "general", label: "", max: this.effort.max, scene: this.effort.scene,
        day: this.effort.day, indefinite: this.effort.indefinite, available: this.effort.available
      }] : [];
    }

    // Casts per day from the Mage spellcasting tables, or spell points.
    const casting = characterCasting(ofType("class").map(c => c.system), {
      level: this.level, used: this.spellsCast, intMod: mods.int, heroicMage: this.heroic?.kind === "mage"
    });
    this.casting = casting && { ...casting, preparedCount: ofType("spell").filter(s => s.system.prepared).length };

    // Armor Class from the best Readied armor and shield.
    const worn = ofType("armor").filter(i => i.system.location === "readied");
    const best = kind => {
      const acs = worn.filter(i => (i.system.category === "shield") === (kind === "shield"))
        .map(i => i.system.ac + armorRuleBonus(rules, i.system.category));
      return acs.length ? Math.max(...acs) : null;
    };
    this.ac = armorClass({
      armor: best("armor"), shield: best("shield"), dexMod: mods.dex, bonus: this.bonuses.ac,
      ...naturalArmor(this.foci, this.level, rules, worn.length > 0)
    });

    // Attack bonus from class progressions (partial classes do not stack).
    const progressions = ofType("class").map(c => c.system.progression);
    const partialWarriors = ofType("class").filter(c => c.system.archetype === "warrior" && c.system.partial).length;
    this.attackBonus = baseAttackBonus(this.level, progressions, partialWarriors) + this.bonuses.attack;

    // Encumbrance from physical items plus coins.
    let readied = 0;
    let stowed = 0;
    for (const item of items) {
      if (!item.system.isPhysical) continue;
      if (item.system.location === "readied" && isWeightless(rules, item)) continue;
      const enc = itemEncumbrance(item.system);
      if (item.system.location === "readied") readied += enc;
      else if (item.system.location === "stowed") stowed += enc;
    }
    const { cp, sp, gp } = this.currency;
    stowed += coinEncumbrance(cp + sp + gp);
    this.encumbrance = encumbrance(gearStrength(rules, scores.str), readied, stowed, {
      readied: ruleTotal(rules, "readied"), move: ruleTotal(rules, "move"), moveFactor: 1 + ruleTotal(rules, "movePercent") / 100
    });
  }
}
