import { rollAttack } from "../combat/attack-card.mjs";
import { heldBy, holding } from "../combat/grapple.mjs";
import { postCheck, postNotice } from "../combat/check-card.mjs";
import { isSecretCreature } from "../secrecy.mjs";
import { isUntrained, untrainedSkillData } from "../character/untrained.mjs";
import { castBlocker, castCost } from "../rules/spellcasting.mjs";
import { HEROIC_INITIATIVE } from "../rules/heroic.mjs";
import {
  DUAL_WIELD, attackAdjustments, hasTrait, initiativeAdjustments, magicSaveBonus, polymathLevel, skillDice, specialistSkills, unarmedMissDamage, unarmedRules
} from "../rules/foci.mjs";
import { armorAllowsMagic, nullifierNear, readiedArmor } from "../character/foci-actions.mjs";
import { npcWeaponParts } from "../rules/npc.mjs";
import { postSpellCard } from "../combat/spell-card.mjs";
import { isRangedWeapon, parseShock, resolveWeaponShock, weaponBonuses, weaponItemShock } from "../rules/attack.mjs";
import { armorCheckPenalty, attackAttributes, casterDamage, checkBonus, classAttackBonus, effectiveSkill, weaponRules } from "../rules/effects.mjs";
import { afterSave, bedRestNights, restRecovery } from "../character/gritty.mjs";
import {
  commitEffort, effortPoolKey, endScene, instinctTriggers, moraleHolds, nightsRest, poolForTradition, reclaimEffort,
  saveSucceeds, skillCheckSucceeds
} from "../rules/checks.mjs";

/** Actor document with WWN roll helpers. */
export class WwnActor extends Actor {
  /** New player characters get friendly tokens linked to the sheet, so damage reaches it. */
  async _preCreate(data, options, user) {
    const allowed = await super._preCreate(data, options, user);
    if (allowed === false) return false;
    if (this.type === "character") {
      const token = data.prototypeToken ?? {};
      this.updateSource({
        prototypeToken: {
          actorLink: token.actorLink ?? true,
          disposition: token.disposition ?? CONST.TOKEN_DISPOSITIONS.FRIENDLY,
          sight: { enabled: token.sight?.enabled ?? true }
        }
      });
      // Every character can roll a skill it lacks, at -1, from the sheet.
      const items = data.items ?? [];
      if (!items.some(isUntrained)) this.updateSource({ items: [...items, untrainedSkillData()] });
    }
    if (this.type === "ship" && !data.img) {
      this.updateSource({ img: "icons/svg/anchor.svg", prototypeToken: { actorLink: true, texture: { src: "icons/svg/anchor.svg" } } });
    }
  }

  /** Roll data with initiative helpers: Dex modifier for PCs, a bonus for NPCs. */
  getRollData() {
    const data = super.getRollData();
    if (this.type === "character") {
      // Heroic Reflexes: heroes win initiative at the start of hostilities. Alert rolls two dice
      // (individual initiative) or adds +1 to the side, and at level 2 acts first.
      const alert = initiativeAdjustments(this.system.foci);
      data.initiativeMod = (this.system.attributes?.dex?.mod ?? 0) + (this.system.heroic ? HEROIC_INITIATIVE : 0) + alert.first;
      // Alert 2 puts only its owner first, so side initiative leaves this out of the side's roll.
      data.initiativeFirst = alert.first;
      data.initiativeDie = alert.die;
      data.initiativeSideBonus = alert.sideBonus;
      data.tieBreak = 0.01;
    } else {
      data.initiativeMod = this.system.initiativeBonus ?? 0;
      data.initiativeFirst = 0;
      data.initiativeDie = "1d8";
      data.initiativeSideBonus = 0;
      data.tieBreak = 0;
    }
    return data;
  }

  /** Roll a saving throw: d20, success on meeting or beating the target. */
  async rollSave(key, extra = {}) {
    let target = this.type === "npc" ? this.system.save : this.system.saves?.[key];
    if (target == null) return null;
    // Even the best fail on a 1, so no target is below 2 (p.282).
    target = Math.max(2, target);
    // Saves against a spell card get Nullifier's or the Dwarf origin's +2 against hostile magic,
    // and so do allies within 20 feet of a Nullifier.
    const foci = this.system.foci ?? {};
    const magical = !!extra.spellMessage && !extra.mundane;
    const magicBonus = magical ? (nullifierNear(this) ? 2 : magicSaveBonus(foci)) : 0;
    const roll = await new Roll(magicBonus ? "1d20 + @magic" : "1d20", { magic: magicBonus }).evaluate();
    const label = this.type === "npc"
      ? game.i18n.localize("WWN.Save.npcLabel")
      : game.i18n.format("WWN.Check.saveLabel", { save: game.i18n.localize(CONFIG.WWN.saves[key]) });
    let success = saveSucceeds(roll.total, target, roll.dice[0]?.total);
    // Nullifier: the day's first failed save against magic succeeds instead.
    const nullified = !success && magical && !!foci.nullifier && !this.getFlag("wwn-auto", "nullifierUsed");
    if (nullified) {
      success = true;
      await this.setFlag("wwn-auto", "nullifierUsed", true);
    }
    const message = await postCheck({
      actor: this, roll,
      label,
      target: nullified ? game.i18n.format("WWN.Focus.nullified", { target }) : `${target}+`,
      success,
      hook: "wwn.save",
      data: { save: key, saveTarget: target, ...extra }
    });
    await afterSave(this);
    return message;
  }

  /**
   * Roll a skill check: 2d6 + skill level + attribute modifier + situational
   * modifier, against an optional difficulty. With `prompt`, ask first.
   */
  async rollSkill(itemId, { attribute, difficulty = null, modifier = 0, prompt = true, rerolled = false, dice: extraDice = null, keepBest = null } = {}) {
    const skill = this.items.get(itemId);
    if (!skill) return null;
    // Medium and heavy armor hinders Sneak, and heavy armor Exert too. The dialog can leave it out.
    const armorPenalty = this.type === "character" ? armorCheckPenalty(this.system.rules, skill.name, readiedArmor(this)) : 0;
    // Skills have no fixed attribute in WWN; the GM names one per check.
    // The dialog starts on the attribute last used with this skill.
    let attr = attribute ?? (skill.getFlag("wwn-auto", "lastAttribute") || skill.system.attribute || null);
    if (prompt) {
      const choice = await promptSkillCheck(skill.name, attr, { armorPenalty });
      if (!choice) return null;
      ({ attribute: attr, difficulty, modifier } = choice);
      if (choice.armor) modifier += armorPenalty;
      if (skill.isOwner) await skill.setFlag("wwn-auto", "lastAttribute", attr ?? "");
    }
    const mod = attr ? (this.system.attributes?.[attr]?.mod ?? 0) : 0;
    // Polymath raises untrained non-combat skills; Specialist and Gifted Chirurgeon roll extra dice.
    const foci = this.system.foci ?? {};
    const level = polymathLevel(foci, effectiveSkill(this.system.rules, skill.name, skill.system.level), skill.system.combat);
    // Extra dice from the situation (Sniper's Eye) count unless a focus already gives more.
    const focusDice = skillDice(foci, skill.name, specialistSkills(this.items));
    const dice = extraDice && focusDice === "2d6" ? extraDice : focusDice;
    const bonus = modifier + checkBonus(this.system.rules, skill.name);
    const roll = await new Roll(`${dice} + @level + @mod + @bonus`, { level, mod, bonus }).evaluate();
    const attrLabel = attr ? `${game.i18n.localize(CONFIG.WWN.attributes[attr])}/` : "";
    // Masterful and Legendary Expertise's rerolls keep the better of the two rolls.
    const total = keepBest === null ? roll.total : Math.max(roll.total, keepBest);
    const again = { itemId, attribute: attr ?? null, difficulty, modifier };
    const nonCombat = !skill.system.combat && !isUntrained(skill);
    return postCheck({
      actor: this, roll, total,
      label: `${attrLabel}${level < 0 ? `${skill.name} (${level})` : `${skill.name}-${level}`}${keepBest === null ? "" : ` (${game.i18n.format("WWN.Check.keptBest", { other: keepBest })})`}`,
      target: difficulty ? game.i18n.format("WWN.Check.difficulty", { value: difficulty }) : "",
      success: skillCheckSucceeds(total, difficulty),
      hook: "wwn.skillCheck",
      data: { skill: skill.name, attribute: attr, difficulty, rerolled },
      // Masterful Expertise: full Experts may reroll one skill check a scene. Heroic Experts
      // have Legendary Expertise in its place.
      reroll: this.system.fullExpert && this.system.heroic?.kind !== "expert" && nonCombat && !rerolled && !this.getFlag("wwn-auto", "masterfulExpertise") ? again : null,
      // Legendary Expertise: Heroic Experts, once a scene, on non-combat checks.
      legendary: this.system.heroic?.kind === "expert" && nonCombat && !rerolled && !this.getFlag("wwn-auto", "legendaryExpertise") ? again : null
    });
  }

  /** NPC skill check: 2d6 + the stat line's Skill bonus. */
  async rollNpcSkill() {
    const choice = await promptSkillCheck(game.i18n.localize("WWN.NPC.skill"), null, { attributes: false });
    if (!choice) return null;
    const roll = await new Roll("2d6 + @skill + @bonus", { skill: this.system.skill, bonus: choice.modifier }).evaluate();
    return postCheck({
      actor: this, roll,
      label: `${this.name}: ${game.i18n.localize("WWN.NPC.skill")}`,
      target: choice.difficulty ? game.i18n.format("WWN.Check.difficulty", { value: choice.difficulty }) : "",
      success: skillCheckSucceeds(roll.total, choice.difficulty),
      hook: "wwn.skillCheck",
      data: { difficulty: choice.difficulty }
    });
  }

  /**
   * Attack with a weapon against the user's targeted tokens.
   * @param {string} itemId
   * @param {object} [opts]
   * @param {boolean} [opts.ranged]     a ranged attack; a melee weapon used this way is thrown and does no Shock
   * @param {boolean} [opts.noDamage]   e.g. Shatter a Shield
   * @param {string} [opts.maneuver]    "shove" or "grapple": the card offers the opposed check
   * @param {boolean} [opts.dualWield]  a weapon in each hand: -1 to hit, +2 damage but not Shock (p.43)
   * @param {boolean} [opts.swarm]      a Swarm Attack: AC, shields and foci don't stop its Shock
   * @param {boolean} [opts.capDamage]  bonus damage can't exceed the weapon's normal maximum (Swarm Attack)
   */
  async rollAttack(itemId, {
    hitMod = 0, damageBonus = 0, shockAnyAC = false, note = "", ranged = false, noDamage = false, capDamage = false,
    autoHit = false, dualWield = false, swarm = false, shockOnly = false, maneuver = null, targetTokens = null
  } = {}) {
    const weapon = this.items.get(itemId);
    if (!weapon) return null;
    // Nobody in a grapple can fight with more than their hands (p.43).
    if (weapon.system.skill !== "punch" && (heldBy(this).length || holding(this))) {
      ui.notifications.warn(game.i18n.format("WWN.Grapple.unarmedOnly", { name: this.name }));
    }
    const shoots = isRangedWeapon(weapon.system);
    const thrown = ranged && !shoots;
    const parts = this.attackParts(weapon, { thrown });
    const hit = parts.hit + (dualWield ? DUAL_WIELD.hit : 0);
    const damage = dualWield ? `${parts.damage} + ${DUAL_WIELD.damage}` : parts.damage;
    let shock = thrown ? null : weaponItemShock(weapon.system.shock);
    if (!thrown && parts.unarmedShock && (!shock || shock.value < parts.unarmedShock.value)) shock = parts.unarmedShock;
    const damageCap = capDamage && damageBonus
      ? (await new Roll(damage).evaluate({ maximize: true })).total : null;
    return rollAttack({
      actor: this, item: weapon, label: weapon.name,
      hitBonus: hit + hitMod, damageFormula: damageBonus ? `${damage} + ${damageBonus}` : damage,
      shock, shockBonus: parts.shockBonus, shockAnyAC: shockAnyAC || parts.shockAnyAC, note, noDamage, damageCap,
      melee: !shoots && !thrown,
      casterBonus: casterDamage(this.system.rules, this.system.level, this.system.fullWarrior),
      autoHitHd: this.system.heroic?.kind === "warrior" ? this.system.level : null,
      autoHit, swarm, shockOnly, maneuver, targetTokens,
      missDamage: thrown ? null : unarmedMissDamage(this.system.foci ?? {}, weapon.system.skill, unarmedRules(this.system.rules))
    });
  }

  /** Hit bonus and damage formula for a weapon owned by a character. */
  attackParts(weapon, { thrown = false } = {}) {
    const sys = this.system;
    const w = weapon.system;
    const rules = sys.rules ?? [];
    const ranged = isRangedWeapon(w);
    const mods = attackAttributes(rules, [...w.attributes]).map(a => sys.attributes?.[a]?.mod ?? 0);
    const attrMod = mods.length ? Math.max(...mods) : 0;
    const level = name => effectiveSkill(rules, name, this.items.find(i => i.type === "skill" && i.name.toLowerCase() === name)?.system.level ?? -1);
    // Thrown weapons, including those only good for throwing, use the better of Stab and Shoot (p.36).
    const hurled = thrown || (ranged && hasTrait(weapon, "T"));
    const skillLevel = hurled && ["stab", "shoot"].includes(w.skill) ? Math.max(level("stab"), level("shoot")) : level(w.skill);
    // Killing Blow and combat foci (Armsmaster, Deadeye, Shocking Assault, Unarmed Combatant...).
    const adj = attackAdjustments({
      foci: sys.foci ?? {}, skill: w.skill, ranged, thrown: hurled, level: sys.level ?? 1, fullWarrior: !!sys.fullWarrior,
      skills: { punch: level("punch"), stab: level("stab"), shoot: level("shoot"), magic: level("magic") },
      unarmed: unarmedRules(rules)
    });
    // Enchantment, masterwork and modifications together, each total capped at +3.
    const bonus = weaponBonuses(weapon);
    const change = weaponRules(rules, weapon.name, { ranged: ranged || thrown });
    const attackBonus = classAttackBonus(rules, w.skill, { attackBonus: sys.attackBonus ?? 0, level: sys.level ?? 1, bonus: sys.bonuses?.attack ?? 0 });
    // Crossbows are simple enough to use untrained (p.36).
    const untrained = ranged && /crossbow|arbalest/i.test(weapon.name ?? "") ? 0 : -2;
    const hit = attackBonus + (skillLevel >= 0 ? skillLevel : untrained) + attrMod + adj.hit + bonus.hit + change.hit;
    let damage = `${adj.die ?? w.damage} + ${attrMod}`;
    if ((w.skill === "punch" || w.addSkill) && skillLevel > 0) damage += ` + ${skillLevel}`;
    if (adj.damage) damage += ` + ${adj.damage}`;
    if (bonus.damage) damage += ` + ${bonus.damage}`;
    if (change.damage) damage += ` + ${change.damage}`;
    return { hit, damage, die: adj.die ?? w.damage, attrMod, skillLevel, shockBonus: attrMod + adj.shock + bonus.damage, shockAnyAC: adj.shockAnyAC, unarmedShock: adj.unarmedShock, notes: adj.notes };
  }

  /**
   * A creature's attack: with one of its weapon items when given, otherwise its
   * stat line's attack, whose Shock already includes modifiers.
   * @param {string} [itemId]
   */
  async rollNpcAttack(itemId) {
    const weapon = itemId ? this.items.get(itemId) : null;
    const parts = await this.npcAttackParts(weapon);
    if (!parts) return null;
    return rollAttack({
      actor: this, item: weapon,
      label: `${this.name}: ${weapon?.name ?? game.i18n.localize("WWN.NPC.attack")}`,
      hitBonus: this.system.attackBonus + (weapon ? weaponBonuses(weapon).hit : 0),
      damageFormula: parts.damageFormula,
      shock: parts.shock,
      melee: weapon ? !isRangedWeapon(weapon.system) : true
    });
  }

  /**
   * The stat line's damage and Shock, ready to roll. "Wpn" means the creature's
   * weapon: an owned weapon item's damage and Shock if it has one, otherwise the
   * GM is asked for them once. Damage that still can't be rolled is also put to
   * the GM. Null if cancelled.
   */
  async npcAttackParts(weapon = null) {
    if (weapon) return npcWeaponParts(this.system, weapon.system, weaponBonuses(weapon).damage);
    let formula = String(this.system.damage || "1d6").trim();
    let shock = parseShock(this.system.shock);
    if (/wpn/i.test(formula) || shock?.weapon) {
      const weapon = this.items.find(i => i.type === "weapon");
      const answer = weapon
        ? { die: weapon.system.damage, shock: weapon.system.shock }
        : await promptWeapon(this.name, formula, this.system.shock);
      if (!answer) return null;
      formula = formula.replace(/wpn/gi, `(${answer.die})`);
      shock = resolveWeaponShock(shock, answer.shock);
    }
    if (!Roll.validate(formula)) {
      formula = await promptFormula(this.name,
        game.i18n.format("WWN.NPC.damagePrompt", { damage: this.system.damage }), "1d6");
    }
    return formula ? { damageFormula: formula, shock } : null;
  }

  /** Morale check: 2d6, the creature breaks if it rolls over its Morale. */
  async rollMorale() {
    const roll = await new Roll("2d6").evaluate();
    return postCheck({
      actor: this, roll,
      label: `${this.name}: ${game.i18n.localize("WWN.NPC.morale")}`,
      target: game.i18n.format("WWN.Check.moraleTarget", { value: this.system.morale }),
      success: moraleHolds(roll.total, this.system.morale),
      successLabel: "WWN.Roll.holds", failureLabel: "WWN.Roll.breaks",
      hook: "wwn.morale",
      secret: isSecretCreature(this)
    });
  }

  /** Instinct check: 1d10, the creature acts on instinct at or under its score. */
  async rollInstinct() {
    const roll = await new Roll("1d10").evaluate();
    return postCheck({
      actor: this, roll,
      label: `${this.name}: ${game.i18n.localize("WWN.NPC.instinct")}`,
      target: game.i18n.format("WWN.Check.instinctTarget", { value: this.system.instinct }),
      success: !instinctTriggers(roll.total, this.system.instinct),
      successLabel: "WWN.Check.keepsHead", failureLabel: "WWN.Check.actsOnInstinct",
      hook: "wwn.instinct",
      secret: isSecretCreature(this)
    });
  }

  /** Effort pools (characters): one per tradition, Legate Effort, or the hand-set pool. */
  get effortPools() {
    return this.system.effortPools ?? [];
  }

  /** Key of the pool an art draws on: its tradition's pool, else the first one. */
  effortPoolFor(art) {
    const tradition = art?.system?.category ? "legate" : art?.system?.tradition;
    return poolForTradition(this.effortPools, tradition)?.key ?? null;
  }

  /** Where a pool's Committed Effort is stored. */
  #poolPath(key) {
    return key === "general" || !this.system.effort?.auto ? "system.effort" : `system.effort.pools.${key}`;
  }

  /** Committed Effort of one pool as {max, scene, day, indefinite}. */
  #poolState(key) {
    const pool = this.effortPools.find(p => p.key === key);
    if (pool) return { max: pool.max, scene: pool.scene, day: pool.day, indefinite: pool.indefinite };
    return this.system.effort;
  }

  /** Values an art's formula may use: @half (rounded up), @skill (its Effort skill), @heal and @mod (best Effort attribute). */
  #artRollData(art) {
    const sys = this.system;
    const level = name => Math.max(0, effectiveSkill(sys.rules, name, this.items.find(i => i.type === "skill" && i.name.toLowerCase() === name.toLowerCase())?.system.level ?? -1));
    const key = effortPoolKey(art.system.tradition);
    const cls = this.items.find(i => i.type === "class" && effortPoolKey(i.system.artTradition || i.name.replace(/^Partial\s+/i, "")) === key);
    const attributes = String(cls?.system.effortAttributes ?? "").split(",").map(a => sys.attributes?.[a.trim().toLowerCase()]?.mod).filter(m => m !== undefined);
    return {
      level: sys.level ?? 1, half: Math.ceil((sys.level ?? 1) / 2), heal: level("heal"),
      skill: cls?.system.effortSkill ? level(cls.system.effortSkill) : 0, mod: attributes.length ? Math.max(...attributes) : 0
    };
  }

  /** Use an art: Commit Effort from its tradition's pool for its duration and announce it. */
  async useArt(itemId, { duration, pool, prompt = true } = {}) {
    const art = this.items.get(itemId);
    if (!art) return null;
    if (prompt && !(await armorAllowsMagic(this, art))) return null;
    duration ??= art.system.effort;
    pool ??= this.effortPoolFor(art);
    const poolLabel = key => this.effortPools.find(p => p.key === key)?.label ?? "";
    const available = key => this.effortPools.find(p => p.key === key)?.available ?? this.system.effort.available ?? 0;
    const tradition = effortPoolKey(art.system.category ? "legate" : art.system.tradition);
    const hasPool = this.effortPools.some(p => [tradition, "general"].includes(p.key));
    if (prompt) {
      const answer = await promptArtUse(art, duration, available(pool), poolLabel(pool), duration !== "none" || hasPool);
      if (!answer) return null;
      duration = answer;
    }
    if (duration !== "none") {
      const state = this.#poolState(pool);
      const next = commitEffort(state, duration);
      if (!next) {
        ui.notifications.warn(game.i18n.format("WWN.Effort.noneLeft", { name: this.name }));
        return null;
      }
      const path = this.#poolPath(pool);
      await this.update({ [`${path}.${duration}`]: next[duration] });
    }
    const lines = [];
    const data = { item: art, duration, pool, targets: [...game.user.targets ?? []] };
    // Arts that harm, heal or call for a save get a card like a spell's.
    const post = () => (art.system.damage || art.system.save
      ? postSpellCard(this, art, lines, { rollData: this.#artRollData(art), hook: "wwn.art", hookData: data })
      : postNotice({ actor: this, label: art.name, lines, hook: "wwn.art", data }));
    // Some traditions have no Effort at all, so there is nothing to report.
    if (duration === "none" && !hasPool) return post();
    if (duration !== "none") lines.push(game.i18n.format("WWN.Effort.committed", { duration: game.i18n.localize(CONFIG.WWN.effortCosts[duration]) }));
    const label = poolLabel(pool);
    lines.push(label
      ? game.i18n.format("WWN.Effort.remainingPool", { value: available(pool), pool: label })
      : game.i18n.format("WWN.Effort.remaining", { value: available(pool) }));
    return post();
  }

  /** Cast a prepared spell: use one of today's casts, or spell points, and post the spell to chat. */
  async castSpell(itemId) {
    const spell = this.items.get(itemId);
    if (spell?.type !== "spell") return null;
    const blocker = castBlocker(spell.system, this.system.casting);
    if (blocker) {
      ui.notifications.warn(game.i18n.format(blocker, { name: spell.name, level: this.system.casting?.maxLevel ?? 0 }));
      return null;
    }
    if (!(await armorAllowsMagic(this, spell))) return null;
    await this.update({ "system.spellsCast": this.system.spellsCast + castCost(spell.system, this.system.casting) });
    const lines = [
      game.i18n.format("WWN.Spell.castLine", { level: spell.system.level }),
      game.i18n.format(this.system.casting.points ? "WWN.Spell.pointsLeft" : "WWN.Spell.castsLeft", { value: this.system.casting.left, max: this.system.casting.max })
    ];
    return postSpellCard(this, spell, lines);
  }

  /** Reclaim one point of indefinitely Committed Effort from a pool (the first with some, by default). */
  async reclaimEffort(poolKey) {
    poolKey ??= this.effortPools.find(p => p.indefinite > 0)?.key ?? "general";
    const state = this.#poolState(poolKey);
    if (!state.indefinite) return null;
    return this.update({ [`${this.#poolPath(poolKey)}.indefinite`]: reclaimEffort(state).indefinite });
  }

  /** Every pool's Committed Effort after a change (scene end or rest), as one update. */
  #effortUpdate(change) {
    if (this.type !== "character") return {};
    const source = this._source.system.effort;
    const { scene, day, indefinite } = change({ scene: source.scene, day: source.day, indefinite: source.indefinite });
    const update = { "system.effort.scene": scene, "system.effort.day": day, "system.effort.indefinite": indefinite };
    for (const [key, state] of Object.entries(source.pools ?? {})) update[`system.effort.pools.${key}`] = change({ ...state });
    return update;
  }

  /** Once-per-scene abilities, ready again: Heroic Determination, Veteran's Luck, the Expertises and Whirlwind Assault. */
  #sceneUses() {
    const update = Object.fromEntries(["veteransLuck", "masterfulExpertise", "whirlwind", "legendaryExpertise"].map(k => [`flags.wwn-auto.-=${k}`, null]));
    if (this.type === "character") update["system.heroicDetermination"] = false;
    return update;
  }

  /** End the scene: Effort Committed for the scene returns, and once-per-scene abilities are ready again. `silent` posts no card. */
  async endScene({ silent = false } = {}) {
    await this.update({ ...this.#effortUpdate(endScene), ...this.#sceneUses() });
    if (silent) return null;
    return postNotice({ actor: this, label: game.i18n.localize("WWN.Rest.endScene"), lines: [game.i18n.localize("WWN.Rest.sceneEffort")] });
  }

  /**
   * A night's rest: Effort returns, Strain drops by 1, HP recovers by level.
   * @param {object} [opts]
   * @param {boolean} [opts.silent]  no card: the party camps or takes downtime together, and one card covers everyone
   * @param {number} [opts.nights]   nights of rest in a row
   */
  async rest({ silent = false, nights = 1 } = {}) {
    const before = { hp: this.system.hp.value, strain: this.system.strain.value };
    let result = { strain: before.strain, hp: before.hp };
    for (let i = 0; i < nights; i++) {
      // A week in bed ends Frailty (p.48).
      const frail = this.system.frail && i < bedRestNights();
      result = nightsRest({
        effort: this.system.effort, strain: result.strain,
        hp: { value: result.hp, max: this.system.hp.max }, level: this.system.level, frail,
        permanent: this.system.strain.permanent ?? 0,
        ...restRecovery(this, frail)
      });
    }
    const update = { ...this.#sceneUses(), ...this.#effortUpdate(e => ({ ...e, scene: 0, day: 0 })), "system.strain.value": result.strain, "system.hp.value": result.hp };
    if (this.type === "character") update["system.spellsCast"] = result.spellsCast;
    if (this.system.frail && nights >= bedRestNights()) update["system.frail"] = false;
    // Once-a-day abilities.
    for (const k of ["unbrokenUsed", "dieHardUsed", "nullifierUsed", "imperviousUsed"]) {
      if (this.getFlag("wwn-auto", k)) update[`flags.wwn-auto.-=${k}`] = null;
    }
    await this.update(update);
    if (silent) {
      Hooks.callAll("wwn.rest", { actor: this, party: true, nights });
      return null;
    }
    return postNotice({
      actor: this, label: game.i18n.localize("WWN.Rest.night"),
      lines: [
        game.i18n.format("WWN.Rest.hp", { from: before.hp, to: result.hp }),
        game.i18n.format("WWN.Rest.strain", { from: before.strain, to: result.strain }),
        game.i18n.localize("WWN.Rest.effort"),
        ...(this.system.casting ? [game.i18n.localize("WWN.Rest.spells")] : [])
      ],
      hook: "wwn.rest"
    });
  }
}

/** Show an art and ask how long its Effort is Committed. Returns the duration, or null if cancelled. */
async function promptArtUse(art, duration, available, poolLabel = "", showEffort = true) {
  const options = Object.entries(CONFIG.WWN.effortCosts)
    .map(([k, label]) => `<option value="${k}"${k === duration ? " selected" : ""}>${game.i18n.localize(label)}</option>`).join("");
  const description = await foundry.applications.ux.TextEditor.implementation.enrichHTML(art.system.description ?? "", {
    relativeTo: art, rollData: art.actor?.getRollData()
  });
  const content = `<div class="wwn-auto wwn-dialog art-use">
    ${description ? `<div class="art-description">${description}</div>` : ""}
    ${showEffort ? `<label>${game.i18n.localize("WWN.Effort.commitLabel")} <select name="duration">${options}</select></label>
    <p class="hint">${poolLabel
    ? game.i18n.format("WWN.Effort.remainingPool", { value: available, pool: poolLabel })
    : game.i18n.format("WWN.Effort.remaining", { value: available })}</p>` : ""}
  </div>`;
  return foundry.applications.api.DialogV2.prompt({
    window: { title: art.name, icon: "fa-solid fa-wand-magic-sparkles" },
    position: { width: 420 },
    content,
    rejectClose: false,
    ok: {
      label: game.i18n.localize("WWN.Effort.useButton"),
      callback: (event, button) => button.form.elements.duration?.value ?? "none"
    }
  });
}

/** Ask for the weapon an NPC's "Wpn" stat line stands for: its die and Shock. */
async function promptWeapon(title, damage, shock) {
  return foundry.applications.api.DialogV2.prompt({
    window: { title },
    content: `<div class="wwn-auto wwn-dialog">
      <p class="hint">${game.i18n.format("WWN.NPC.weaponPrompt", { damage, shock: shock || "-" })}</p>
      <label>${game.i18n.localize("WWN.NPC.weaponDie")} <input type="text" name="die" value="1d8" autofocus></label>
      <label>${game.i18n.localize("WWN.NPC.weaponShock")} <input type="text" name="shock" value="2/15" placeholder="2/15"></label>
    </div>`,
    rejectClose: false,
    ok: {
      label: game.i18n.localize("WWN.Check.roll"),
      callback: (event, button) => {
        const die = button.form.elements.die.value.trim();
        if (!Roll.validate(die)) return null;
        const parsed = parseShock(button.form.elements.shock.value);
        return { die, shock: parsed && !parsed.weapon ? parsed : null };
      }
    }
  });
}

async function promptFormula(title, hint, value) {
  return foundry.applications.api.DialogV2.prompt({
    window: { title },
    content: `<div class="wwn-auto wwn-dialog"><p class="hint">${hint}</p>
      <label>${game.i18n.localize("WWN.NPC.damage")} <input type="text" name="formula" value="${value}" autofocus></label></div>`,
    rejectClose: false,
    ok: {
      label: game.i18n.localize("WWN.Check.roll"),
      callback: (event, button) => {
        const formula = button.form.elements.formula.value.trim();
        return Roll.validate(formula) ? formula : null;
      }
    }
  });
}

/**
 * Ask for the attribute, difficulty and modifier of a skill check, and whether armor hinders it.
 * @returns {Promise<{attribute:string|null, difficulty:number|null, modifier:number, armor:boolean}|null>}
 */
async function promptSkillCheck(title, attribute, { attributes = true, armorPenalty = 0 } = {}) {
  const opt = (value, label, selected) =>
    `<option value="${value}"${selected ? " selected" : ""}>${game.i18n.localize(label)}</option>`;
  const attrOptions = Object.entries(CONFIG.WWN.skillAttributes)
    .map(([k, label]) => opt(k, label, (attribute ?? "") === k)).join("");
  const diffOptions = Object.entries(CONFIG.WWN.difficulties)
    .map(([k, label]) => opt(k, label, k === "8")).join("");
  const content = `<div class="wwn-auto wwn-dialog">
    ${attributes ? `<label>${game.i18n.localize("WWN.Check.attribute")} <select name="attribute">${attrOptions}</select></label>` : ""}
    <label>${game.i18n.localize("WWN.Check.difficultyLabel")} <select name="difficulty">${diffOptions}</select></label>
    <label>${game.i18n.localize("WWN.Check.modifier")} <input type="number" name="modifier" value="0"></label>
    ${armorPenalty ? `<label>${game.i18n.format("WWN.Check.armorPenalty", { value: armorPenalty })} <input type="checkbox" name="armor" checked></label>` : ""}
  </div>`;
  return foundry.applications.api.DialogV2.prompt({
    window: { title },
    content,
    rejectClose: false,
    ok: {
      label: game.i18n.localize("WWN.Check.roll"),
      callback: (event, button) => {
        const form = button.form;
        return {
          attribute: form.elements.attribute?.value || null,
          difficulty: form.elements.difficulty.value ? Number(form.elements.difficulty.value) : null,
          modifier: Number(form.elements.modifier.value) || 0,
          armor: !!form.elements.armor?.checked
        };
      }
    }
  });
}
