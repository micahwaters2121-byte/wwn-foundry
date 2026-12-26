/** Running projects: starting, passing time, the finishing check, flaws and results. */
import { postCheck, postNotice } from "../combat/check-card.mjs";
import { acceptFlaw, advanceProjects, armorBonusLeft, FLAW_DICE, isReady, payFromPurse, progressPct, startOver, timeParts } from "../rules/projects.mjs";
import { accrueWages } from "../rules/hirelings.mjs";
import { addEntry, getList, setList, updateEntry } from "./data.mjs";
import { rollToolTable } from "./tables.mjs";
import { focusLevels } from "../rules/foci.mjs";
import { isLeadGM } from "../lead-window.mjs";

const SYSTEM = "wwn-auto";
const FLAW_TABLES = { magic: "itemFlaw", research: "spellFlaw" };
const FLAW_PAGES = { magic: 93, research: 89 };

export const projectIcon = {
  mundane: "icons/svg/anchor.svg", magic: "icons/svg/aura.svg", modification: "icons/svg/upgrade.svg",
  alchemy: "icons/svg/tankard.svg", learn: "icons/svg/book.svg", research: "icons/svg/book.svg", custom: "icons/svg/clockwork.svg"
};

export function timeText(days) {
  const { unit, n } = timeParts(days);
  // The browser knows the plural forms of units in every language.
  return new Intl.NumberFormat(game.i18n.lang, { style: "unit", unit: unit.slice(0, -1), unitDisplay: "long" }).format(n);
}

// Names typed by players go into chat cards, so they are escaped.
const escape = s => foundry.utils.escapeHTML(String(s ?? ""));

export const silver = n => Math.round(n * 10) / 10;

/** Take a cost from the purse; warns and returns false when it is short. */
export async function spend(actor, cost) {
  if (!(cost > 0)) return true;
  const purse = payFromPurse(actor.system.currency, cost);
  if (!purse) {
    ui.notifications.warn(game.i18n.format("WWN.Project.tooPoor", { name: actor.name, cost: silver(cost) }));
    return false;
  }
  await actor.update({ "system.currency": purse });
  return true;
}

/** Level of the Artisan focus, 0 without it. */
export const artisanLevel = actor => focusLevels(actor.items.filter(i => i.type === "focus")).artisan ?? 0;

function skillParts(actor, project) {
  const level = actor.items.find(i => i.type === "skill" && i.name.toLowerCase() === project.skill.toLowerCase())?.system.level ?? -1;
  const mods = (project.attributes.length ? project.attributes : ["int"]).map(a => actor.system.attributes[a]?.mod ?? 0);
  return { level, mod: Math.max(...mods) };
}

async function rollCheck(actor, project, difficulty, label) {
  const { level, mod } = skillParts(actor, project);
  const bonus = project.bonus + project.retryBonus;
  const roll = await new Roll("2d6 + @level + @mod + @bonus", { level, mod, bonus }).evaluate();
  const success = roll.total >= difficulty;
  await postCheck({
    actor, roll, label, target: game.i18n.format("WWN.Check.difficulty", { value: difficulty }), success,
    hook: "wwn.skillCheck", data: { skill: project.skill, difficulty, project: project.id }
  });
  return success;
}

/**
 * Begin a project: pay for it, roll the rush check if there is one, and add it
 * to the sheet.
 */
export async function startProject(actor, { name, kind, plan, data = {}, pay = true }) {
  const cost = plan.materials + plan.lab;
  if (kind === "research" && getList(actor, "projects").some(p => p.kind === "research" && ["active", "paused", "failed"].includes(p.state))) {
    ui.notifications.warn(game.i18n.localize("WWN.Project.oneResearch"));
    return false;
  }
  if (pay && !await spend(actor, cost)) return false;
  const project = {
    name, kind, img: projectIcon[kind], state: "active", daysDone: 0, daysNeeded: plan.days, baseDays: plan.days,
    cost, difficulty: plan.difficulty ?? 0, bonus: plan.bonus, retryBonus: 0, skill: plan.skill, attributes: plan.attributes,
    needsParts: plan.components || plan.salvage > 0, hasParts: false, salvage: plan.salvage, flaws: [],
    data: { ...data, paid: pay, materials: plan.materials }
  };
  const lines = [];
  if (plan.rushDifficulty) {
    if (await rollCheck(actor, project, plan.rushDifficulty, game.i18n.format("WWN.Project.rushLabel", { name }))) {
      project.daysNeeded = project.baseDays = plan.days / 2;
    } else {
      // Half the materials are ruined and must be bought again.
      const ruined = plan.materials / 2;
      lines.push(game.i18n.format("WWN.Project.rushFailed", { cost: silver(ruined) }));
      if (pay && !await spend(actor, ruined)) project.state = "paused";
      else project.cost += ruined;
    }
  }
  await addEntry(actor, "projects", project);
  lines.unshift(game.i18n.format("WWN.Project.started", { time: timeText(project.daysNeeded), cost: silver(project.cost) }));
  await postNotice({ actor, label: escape(name), lines, hook: "wwn.project", data: { project } });
  return true;
}

/** Add days of work to one project without moving the world clock. */
export function workOn(actor, id, days) {
  const list = getList(actor, "projects").map(p => p.id === id ? advanceProjects([p], days).list[0] : p);
  return setList(actor, "projects", list);
}

/** Make the finishing check, if any, and hand over the result. */
export async function finishProject(actor, id) {
  const project = getList(actor, "projects").find(p => p.id === id);
  if (!project || !isReady(project)) return null;
  let success = true;
  // An Artisan at level 2 never fails at masterwork, even work begun before.
  const sure = project.kind === "mundane" && project.data.masterwork && artisanLevel(actor) >= 2;
  if (project.difficulty && !sure) success = await rollCheck(actor, project, project.difficulty, project.name);
  // A failed masterwork is still an ordinary item.
  if (!success && !(project.kind === "mundane" && project.data.masterwork)) {
    return updateEntry(actor, "projects", id, { state: "failed" });
  }
  await deliver(actor, project, success);
  await updateEntry(actor, "projects", id, { state: "done" });
  return postNotice({
    actor, label: escape(project.name),
    lines: [game.i18n.localize(success ? "WWN.Project.finished" : "WWN.Project.ordinary")],
    hook: "wwn.projectDone", data: { project, success }
  });
}

/** After a failure: roll a flaw and carry on for half the time. */
export async function takeFlaw(actor, id) {
  const project = getList(actor, "projects").find(p => p.id === id);
  const die = FLAW_DICE[project?.kind];
  if (!die || project.state !== "failed") return null;
  const drawn = await rollToolTable(FLAW_TABLES[project.kind]);
  const total = drawn?.total ?? (await new Roll(`1d${die}`).evaluate()).total;
  const text = drawn?.text || game.i18n.format("WWN.Project.flawPage", { roll: total, page: FLAW_PAGES[project.kind] });
  const next = acceptFlaw(project, total);
  next.flaws = [...project.flaws, text];
  // A spell that turns out harder than the caster can manage ends the project.
  const cannotCast = next.kind === "research" && next.data.level > (actor.system.casting?.maxLevel ?? 5);
  if (cannotCast) next.state = "lost";
  await updateEntry(actor, "projects", id, next);
  return postNotice({
    actor, label: game.i18n.format("WWN.Project.flawTitle", { name: escape(project.name) }),
    lines: [text, next.state === "lost" ? game.i18n.localize("WWN.Project.allLost")
      : game.i18n.format("WWN.Project.flawTime", { time: timeText(next.daysNeeded), bonus: next.retryBonus })]
  });
}

/**
 * After a failed brew: push the reaction and roll once more. Failing again
 * loses the batch and brings an accident.
 */
export async function pushReaction(actor, id) {
  const project = getList(actor, "projects").find(p => p.id === id);
  if (project?.kind !== "alchemy" || project.state !== "failed") return null;
  const label = game.i18n.format("WWN.Project.pushLabel", { name: project.name });
  if (await rollCheck(actor, project, project.difficulty, label)) {
    await deliver(actor, project, true);
    await updateEntry(actor, "projects", id, { state: "done" });
    return postNotice({ actor, label: escape(project.name), lines: [game.i18n.localize("WWN.Project.finished")], hook: "wwn.projectDone", data: { project, success: true } });
  }
  const accident = await rollToolTable("alchemyAccident");
  await updateEntry(actor, "projects", id, { state: "lost" });
  return postNotice({ actor, label: escape(project.name), lines: [game.i18n.localize("WWN.Project.accident"), ...(accident?.text ? [accident.text] : [])] });
}

/** After a failure: pay again and begin again. */
export async function restartProject(actor, id) {
  const project = getList(actor, "projects").find(p => p.id === id);
  if (!project || !["failed", "lost"].includes(project.state)) return null;
  // The laboratory survives; only the materials are bought again.
  if (project.data.paid && !await spend(actor, project.data.materials ?? project.cost)) return null;
  return updateEntry(actor, "projects", id, startOver(project));
}

/* ---------- Results ---------- */


function describe(project) {
  const text = project.data.description ? `<p>${escape(project.data.description).replace(/\n/g, "<br>")}</p>` : "";
  const flaws = project.flaws.length
    ? `<p><strong>${game.i18n.localize("WWN.Project.flaws")}</strong></p><ul>${project.flaws.map(f => `<li>${f}</li>`).join("")}</ul>` : "";
  return text + flaws;
}

async function sourceData(uuid) {
  const doc = uuid ? await fromUuid(uuid) : null;
  if (!doc) return null;
  const data = doc.toObject();
  delete data._id;
  data._stats = { ...data._stats, compendiumSource: doc.pack ? doc.uuid : data._stats?.compendiumSource };
  return data;
}

function addFlag(data, key, value) {
  data.flags = { ...data.flags, [SYSTEM]: { ...data.flags?.[SYSTEM], [key]: value } };
}

/** Hit and damage bonuses from magic, masterwork and modifications together stop at +3. */
const capped = (item, key, extra) => {
  const magic = Number(item.system?.magicBonus) || 0;
  return Math.max(0, Math.min(3 - magic, (Number(item.flags?.[SYSTEM]?.[key]) || 0) + extra));
};

async function deliver(actor, project, success) {
  const d = project.data;
  if (project.kind === "mundane") {
    const item = await sourceData(d.sourceUuid) ?? { name: project.name, type: "gear", system: {} };
    // "Arrows, 20" holds 20 arrows, so making it once gives 20.
    item.system.quantity = (item.system.quantity || 1) * (d.quantity ?? 1);
    if (d.masterwork && success) {
      item.name = game.i18n.format("WWN.Project.masterworkName", { name: item.name });
      addFlag(item, "masterwork", true);
      if (item.type === "weapon") addFlag(item, "hitBonus", capped(item, "hitBonus", 1));
      if (item.type === "armor") item.system.encumbrance = Math.min(item.system.encumbrance, Math.max(1, item.system.encumbrance - 1));
    }
    return actor.createEmbeddedDocuments("Item", [item]);
  }
  if (project.kind === "magic") {
    const item = await sourceData(d.sourceUuid) ?? { type: "gear", system: {} };
    item.name = project.name;
    item.system.description = (item.system.description ?? "") + describe(project);
    item.system.quantity = d.doses ?? 1;
    if (d.magicBonus) {
      if (item.type === "weapon") item.system.magicBonus = d.magicBonus;
      if (item.type === "armor") {
        item.system.ac += d.magicBonus;
        addFlag(item, "acBonus", d.magicBonus);
      }
    }
    addFlag(item, "crafted", true);
    return actor.createEmbeddedDocuments("Item", [item]);
  }
  if (["learn", "alchemy"].includes(project.kind) || (project.kind === "custom" && d.sourceUuid)) {
    const item = await sourceData(d.sourceUuid);
    if (!item) return null;
    if (item.type === "spell") item.system.prepared = false;
    return actor.createEmbeddedDocuments("Item", [item]);
  }
  if (project.kind === "research") {
    return actor.createEmbeddedDocuments("Item", [{
      name: project.name, type: "spell", img: "icons/svg/book.svg",
      system: { level: Math.min(5, d.level), tradition: d.tradition ?? "", description: describe(project), prepared: false }
    }]);
  }
  if (project.kind === "modification") {
    const target = actor.items.get(d.targetId);
    if (!target) return ui.notifications.warn(game.i18n.localize("WWN.Project.targetGone"));
    const mod = d.modUuid ? await fromUuid(d.modUuid) : null;
    const info = mod?.getFlag(SYSTEM, "modification") ?? {};
    const mods = target.getFlag(SYSTEM, "modifications") ?? [];
    const update = { [`flags.${SYSTEM}.modifications`]: [...mods, { name: d.modName, uuid: d.modUuid ?? "", noMaintenance: !!d.noMaintenance }] };
    for (const key of ["hitBonus", "damageBonus"]) {
      if (info[key] && target.type === "weapon") update[`flags.${SYSTEM}.${key}`] = capped(target, key, Number(info[key]));
    }
    if (info.encumbrance) update["system.encumbrance"] = Math.max(0, target.system.encumbrance + Number(info.encumbrance));
    if (info.ac && target.type === "armor") {
      // What magic and earlier modifications gave: noted on the item, or a "+1" in its name.
      const already = Number(target.getFlag(SYSTEM, "acBonus") ?? /\+(\d)/.exec(target.name)?.[1] ?? 0);
      const gain = armorBonusLeft(already, Number(info.ac));
      update["system.ac"] = target.system.ac + gain;
      update[`flags.${SYSTEM}.acBonus`] = already + gain;
    }
    await target.update(update);
    if (mod?.effects.size) await target.createEmbeddedDocuments("ActiveEffect", mod.effects.map(e => ({ ...e.toObject(), _id: undefined, transfer: true })));
  }
  return null;
}

/* ---------- Time ---------- */

async function passTime(days) {
  for (const actor of game.actors.filter(a => a.type === "character")) {
    const projects = getList(actor, "projects");
    const hirelings = getList(actor, "hirelings");
    const { list, finished } = advanceProjects(projects, days);
    const update = {};
    if (list.some((p, i) => p !== projects[i])) update["system.projects"] = list;
    const unpaid = [];
    if (hirelings.some(h => h.active && h.wage > 0)) {
      const when = game.time?.worldTime ?? 0;
      update["system.hirelings"] = accrueWages(hirelings, days).map(({ loyaltyDrop, ...h }) => {
        if (!loyaltyDrop) return h;
        const text = game.i18n.format("WWN.Hire.unpaidDrop", { loyalty: game.i18n.localize(`WWN.HireLoyalty.${h.loyalty}`) });
        unpaid.push(`${escape(h.name)}: ${text}`);
        return { ...h, loyaltyLog: [...(h.loyaltyLog ?? []), { text, when }].slice(-20) };
      });
    }
    if (!foundry.utils.isEmpty(update)) await actor.update(update);
    if (unpaid.length) await postNotice({ actor, label: game.i18n.localize("WWN.Hire.loyalty"), lines: unpaid });
    for (const p of finished) {
      const waiting = p.needsParts && !p.hasParts;
      await postNotice({ actor, label: escape(p.name), lines: [game.i18n.localize(waiting ? "WWN.Project.readyParts" : "WWN.Project.ready")] });
    }
  }
}

export function registerProjectTime() {
  // One batch at a time, so quick clicks can't work from a stale list.
  let queue = Promise.resolve();
  const pass = days => {
    if (!days || !isLeadGM()) return;
    queue = queue.then(() => passTime(days)).catch(err => console.error("wwn-auto | Passing time on projects failed", err));
  };
  // The calendar's hook skips date corrections; core world time stands in when the calendar is absent.
  Hooks.on("wwn.timePassed", ({ seconds }) => pass(seconds / 86400));
  Hooks.on("updateWorldTime", (time, delta, options) => {
    if (!game.wwn?.time && !options?.wwnSetDate) pass(delta / 86400);
  });
}

/** Projects as the sheet shows them. */
export function projectContext(actor) {
  return getList(actor, "projects").map(p => {
    const ready = isReady(p);
    const running = ["active", "paused"].includes(p.state);
    const left = Math.max(0, p.daysNeeded - p.daysDone);
    return {
      ...p, ready, running, paused: p.state === "paused", failed: p.state === "failed", lost: p.state === "lost", done: p.state === "done",
      pct: progressPct(p), left: left > 1e-6 ? timeText(left) : "", kindLabel: `WWN.ProjectKind.${p.kind}`,
      check: p.difficulty ? `${p.skill} ${p.difficulty}+` : "", bonusTotal: p.bonus + p.retryBonus,
      canPush: p.state === "failed" && p.kind === "alchemy",
      canFlaw: p.state === "failed" && p.kind in FLAW_DICE,
      partsLabel: p.salvage ? game.i18n.format("WWN.Project.salvage", { n: p.salvage }) : game.i18n.localize("WWN.Project.components"),
      stateLabel: `WWN.ProjectState.${ready ? "ready" : p.state}`
    };
  });
}

