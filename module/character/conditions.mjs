/**
 * Conditions: a status icon for each WWN condition, applied and removed from
 * chat cards. Also keeps Frail and Mortally Wounded in step with the sheet.
 */
import { TOTAL_DEFENSE } from "../combat/attack-card.mjs";
import { postCheck, postNotice } from "../combat/check-card.mjs";
import { isLeadGM } from "../lead-window.mjs";

const SYSTEM = "wwn-auto";
const { DialogV2 } = foundry.applications.api;
const icon = name => `icons/svg/${name}.svg`;

/** Every condition, in the order the token menu and the chat dialog list them. */
export const CONDITIONS = [
  ["dead", "skull"], ["mortallyWounded", "bones"], ["unconscious", "unconscious"], ["frail", "degen"],
  ["prone", "falling"], ["grappled", "trap"], ["restrain", "net"], ["stun", "daze"], ["paralysis", "paralysis"],
  ["blind", "blind"], ["deaf", "deaf"], ["silence", "silenced"], ["fear", "terror"], ["broken", "down"],
  ["instinct", "pawprint"], ["surprised", "hazard"], ["poison", "poison"], ["disease", "biohazard"],
  ["curse", "sun"], ["burning", "fire"], ["exhausted", "downgrade"], ["starving", "tankard"],
  ["invisible", "invisible"], [TOTAL_DEFENSE, "shield"]
].map(([id, img]) => ({ id, name: `WWN.Cond.${id}`, img: icon(img) }));

/** Lengths offered in the chat dialog. */
const DURATIONS = {
  "": null,
  round: { value: 1, units: "rounds" },
  rounds3: { value: 3, units: "rounds" },
  scene: { value: 600, units: "seconds" },
  hour: { value: 3600, units: "seconds" },
  day: { value: 86400, units: "seconds" }
};

/** Rounds a Mortally Wounded character survives. */
const DEATH_ROUNDS = 6;

export async function setCondition(actor, id, active, duration = null) {
  if (!actor || actor.statuses.has(id) === active) return null;
  if (!active) {
    // Remove every effect that carries the status, not only the plain icon.
    const ids = actor.effects.filter(e => e.statuses.has(id)).map(e => e.id);
    return ids.length ? actor.deleteEmbeddedDocuments("ActiveEffect", ids) : null;
  }
  const cls = CONFIG.ActiveEffect.documentClass;
  const effect = await cls.fromStatusEffect(id, { parent: actor });
  if (duration) effect.updateSource({ duration });
  if (id === "dead") effect.updateSource({ "flags.core.overlay": true });
  return actor.createEmbeddedDocuments("ActiveEffect", [effect.toObject()]);
}

/** Ask which conditions a creature has. Returns {ids, duration} or null. */
async function promptConditions(actor) {
  const boxes = CONDITIONS.map(c => `<label class="cond-choice"><input type="checkbox" name="cond" value="${c.id}"${actor.statuses.has(c.id) ? " checked" : ""}>
    <img src="${c.img}" alt=""><span>${game.i18n.localize(c.name)}</span></label>`).join("");
  const durations = Object.keys(DURATIONS)
    .map(k => `<option value="${k}">${game.i18n.localize(`WWN.CondTime.${k || "none"}`)}</option>`).join("");
  return DialogV2.prompt({
    window: { title: game.i18n.format("WWN.CondUi.title", { name: actor.name }), icon: "fa-solid fa-person-falling-burst" },
    position: { width: 460 },
    content: `<div class="wwn-auto wwn-dialog"><div class="cond-grid">${boxes}</div>
      <label>${game.i18n.localize("WWN.CondUi.duration")} <select name="duration">${durations}</select></label></div>`,
    rejectClose: false,
    ok: {
      label: game.i18n.localize("WWN.CondUi.save"),
      callback: (event, button) => ({
        ids: [...button.form.querySelectorAll("[name=cond]:checked")].map(i => i.value),
        duration: DURATIONS[button.form.elements.duration.value] ?? null
      })
    }
  });
}

/** Actors a chat card is about, keyed the way the card stores its conditions. */
function cardTargets(message, html) {
  const flags = message.flags?.[SYSTEM] ?? {};
  const targets = flags.attack?.targets ?? flags.spell?.targets ?? flags.morale?.targets;
  if (targets) {
    const rows = html.querySelectorAll(".card-target");
    return targets.map((t, i) => ({ key: String(i), uuid: t.actorUuid, el: rows[i] })).filter(t => t.uuid && t.el);
  }
  if (flags.check?.kind === "wwn.save" || flags.check?.kind === "wwn.morale" || flags.check?.kind === "wwn.instinct") {
    const actor = ChatMessage.getSpeakerActor(message.speaker);
    const el = html.querySelector(".wwn-card");
    return actor && el ? [{ key: "self", uuid: actor.uuid, el }] : [];
  }
  return [];
}

async function changeFromCard(message, key, uuid) {
  const actor = await fromUuid(uuid);
  if (!actor) return;
  const answer = await promptConditions(actor);
  if (!answer) return;
  const listed = new Set(message.getFlag(SYSTEM, "conditions")?.[key] ?? []);
  for (const { id } of CONDITIONS) {
    const want = answer.ids.includes(id);
    if (want !== actor.statuses.has(id)) {
      await setCondition(actor, id, want, answer.duration);
      if (want) listed.add(id);
    }
    if (!want) listed.delete(id);
  }
  await message.setFlag(SYSTEM, "conditions", { ...message.getFlag(SYSTEM, "conditions"), [key]: [...listed] });
}

async function removeFromCard(message, key, uuid, id) {
  await setCondition(await fromUuid(uuid), id, false);
  const all = message.getFlag(SYSTEM, "conditions") ?? {};
  await message.setFlag(SYSTEM, "conditions", { ...all, [key]: (all[key] ?? []).filter(c => c !== id) });
}

function decorateCard(message, html) {
  if (!game.user.isGM) return;
  const applied = message.getFlag(SYSTEM, "conditions") ?? {};
  for (const { key, uuid, el } of cardTargets(message, html)) {
    const row = document.createElement("div");
    row.className = "cond-row";
    for (const id of applied[key] ?? []) {
      const c = CONDITIONS.find(x => x.id === id);
      if (!c) continue;
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "cond-chip";
      chip.dataset.tooltip = game.i18n.localize("WWN.CondUi.remove");
      chip.innerHTML = `<img src="${c.img}" alt=""><span>${game.i18n.localize(c.name)}</span><i class="fa-solid fa-xmark"></i>`;
      chip.addEventListener("click", () => removeFromCard(message, key, uuid, id));
      row.append(chip);
    }
    const add = document.createElement("button");
    add.type = "button";
    add.className = "cond-add";
    add.innerHTML = `<i class="fa-solid fa-plus"></i> ${game.i18n.localize("WWN.CondUi.add")}`;
    add.addEventListener("click", () => changeFromCard(message, key, uuid));
    row.append(add);
    el.append(row);
  }
}

/* ---------- Mortal wounds and frailty ---------- */

function currentRound(actor) {
  const combat = game.combats.find(c => c.started && c.combatants.some(x => x.actor === actor));
  return combat ? { combat: combat.id, round: combat.round } : null;
}

async function fallMortallyWounded(actor) {
  if (actor.system.frail) {
    await setCondition(actor, "dead", true);
    return postNotice({ actor, label: game.i18n.localize("WWN.Mortal.title"), lines: [game.i18n.format("WWN.Mortal.frailDeath", { name: actor.name })] });
  }
  const when = currentRound(actor);
  await setCondition(actor, "mortallyWounded", true);
  await actor.setFlag(SYSTEM, "mortal", when ?? { combat: null, round: 0 });
  const lines = [game.i18n.format("WWN.Mortal.down", { name: actor.name })];
  if (when) lines.push(game.i18n.format("WWN.Mortal.deadline", { round: when.round + DEATH_ROUNDS }));
  const message = await postNotice({ actor, label: game.i18n.localize("WWN.Mortal.title"), lines });
  return message.setFlag(SYSTEM, "mortalCard", { actorUuid: actor.uuid });
}

/** Difficulty to stabilize: 8, one more per full round since the fall, 2 more without medical gear. */
export function stabilizeDifficulty(roundsDown, hasTools = true) {
  return 8 + Math.max(0, roundsDown) + (hasTools ? 0 : 2);
}

function roundsDown(actor) {
  const flag = actor.getFlag(SYSTEM, "mortal");
  const combat = flag?.combat && game.combats.get(flag.combat);
  return combat ? combat.round - flag.round : 0;
}

async function stabilize(uuid) {
  const patient = await fromUuid(uuid);
  if (!patient?.statuses.has("mortallyWounded")) return ui.notifications.info(game.i18n.localize("WWN.Mortal.notNeeded"));
  const healer = canvas.tokens?.controlled.map(t => t.actor).find(a => a?.isOwner && a !== patient && a.type === "character")
    ?? (game.user.character !== patient ? game.user.character : null);
  if (!healer) return ui.notifications.warn(game.i18n.localize("WWN.Mortal.noHealer"));
  const tools = await DialogV2.prompt({
    window: { title: game.i18n.format("WWN.Mortal.stabilizeName", { name: patient.name }) },
    content: `<div class="wwn-auto wwn-dialog"><p class="hint">${game.i18n.format("WWN.Mortal.healer", { name: healer.name })}</p>
      <label>${game.i18n.localize("WWN.Mortal.tools")} <input type="checkbox" name="tools" checked></label></div>`,
    rejectClose: false,
    ok: { label: game.i18n.localize("WWN.Check.roll"), callback: (event, button) => ({ has: button.form.elements.tools.checked }) }
  });
  if (!tools) return null;
  const difficulty = stabilizeDifficulty(roundsDown(patient), tools.has);
  const level = healer.items.find(i => i.type === "skill" && i.name.toLowerCase() === "heal")?.system.level ?? -1;
  const mod = Math.max(healer.system.attributes.int.mod, healer.system.attributes.dex.mod);
  const roll = await new Roll("2d6 + @level + @mod", { level, mod }).evaluate();
  return postCheck({
    actor: healer, roll, label: game.i18n.format("WWN.Mortal.stabilizeName", { name: patient.name }),
    target: game.i18n.format("WWN.Check.difficulty", { value: difficulty }), success: roll.total >= difficulty,
    hook: "wwn.skillCheck", data: { skill: "Heal", difficulty, stabilizes: patient.uuid }
  });
}

async function recordStabilized(check) {
  const patient = await fromUuid(check.stabilizes);
  if (!check.success || !patient?.statuses.has("mortallyWounded")) return;
  await setCondition(patient, "mortallyWounded", false);
  await setCondition(patient, "unconscious", true, DURATIONS.scene);
  await patient.update({ "system.hp.value": 1, "system.frail": true });
  await postNotice({ actor: patient, label: game.i18n.localize("WWN.Mortal.title"), lines: [game.i18n.format("WWN.Mortal.stable", { name: patient.name })] });
}

async function checkDeaths(combat) {
  for (const actor of new Set(combat.combatants.map(c => c.actor))) {
    if (!actor?.statuses.has("mortallyWounded")) continue;
    const flag = actor.getFlag(SYSTEM, "mortal");
    if (flag?.combat !== combat.id || combat.round - flag.round <= DEATH_ROUNDS) continue;
    await setCondition(actor, "mortallyWounded", false);
    await setCondition(actor, "dead", true);
    await postNotice({ actor, label: game.i18n.localize("WWN.Mortal.title"), lines: [game.i18n.format("WWN.Mortal.died", { name: actor.name })] });
  }
}

export function registerConditions() {
  game.settings.register(SYSTEM, "mortalWounds", {
    name: "WWN.Settings.mortalWounds.name", hint: "WWN.Settings.mortalWounds.hint",
    scope: "world", config: true, type: Boolean, default: true
  });

  // WWN conditions come first in the token menu; Foundry's other icons stay available after them.
  CONDITIONS.forEach((c, order) => {
    CONFIG.statusEffects[c.id] = { ...(CONFIG.statusEffects[c.id] ?? {}), ...c, order: order - CONDITIONS.length };
  });
  CONFIG.statusEffects[TOTAL_DEFENSE].system = { changes: [{ key: "system.bonuses.ac", type: "add", value: 2 }] };

  Hooks.on("renderChatMessageHTML", decorateCard);
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const card = message.getFlag(SYSTEM, "mortalCard");
    if (!card) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "cond-add";
    button.innerHTML = `<i class="fa-solid fa-kit-medical"></i> ${game.i18n.localize("WWN.Mortal.stabilize")}`;
    button.addEventListener("click", () => stabilize(card.actorUuid));
    html.querySelector(".wwn-card")?.append(button);
  });
  Hooks.on("createChatMessage", message => {
    const check = message.getFlag(SYSTEM, "check");
    if (check?.stabilizes && isLeadGM()) recordStabilized(check);
  });

  Hooks.on("updateActor", async (actor, change) => {
    if (!isLeadGM() || actor.type !== "character") return;
    const frail = foundry.utils.getProperty(change, "system.frail");
    if (frail !== undefined) await setCondition(actor, "frail", frail);
    const hp = foundry.utils.getProperty(change, "system.hp.value");
    if (hp === undefined || !game.settings.get(SYSTEM, "mortalWounds")) return;
    const down = actor.statuses.has("mortallyWounded") || actor.statuses.has("dead");
    if (hp <= 0 && !down) await fallMortallyWounded(actor);
    else if (hp > 0 && down) {
      await setCondition(actor, "mortallyWounded", false);
      await setCondition(actor, "dead", false);
    }
  });
  // Toggling the Frail icon on a token sets the sheet's Frail switch, and the reverse above.
  const syncFrail = value => effect => {
    const actor = effect.parent;
    if (!isLeadGM() || actor?.type !== "character" || !effect.statuses?.has("frail")) return;
    if (actor.system.frail !== value) actor.update({ "system.frail": value });
  };
  Hooks.on("createActiveEffect", syncFrail(true));
  Hooks.on("deleteActiveEffect", syncFrail(false));
  Hooks.on("updateCombat", (combat, change) => {
    if (isLeadGM() && "round" in change && game.settings.get(SYSTEM, "mortalWounds")) checkDeaths(combat);
  });
}
