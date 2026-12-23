/** Hirelings and henchmen on the employer's sheet: hiring, wages and Morale. */
import { postCheck, postNotice } from "../combat/check-card.mjs";
import { henchmenLimit, loyaltyStep, payWages, wageOf, wagesOwed } from "../rules/hirelings.mjs";
import { moraleHolds } from "../rules/checks.mjs";
import { addEntry, getList, LOYALTIES, SHARES, updateEntry } from "./data.mjs";
import { silver, spend } from "./projects.mjs";
import { hirelingOffers } from "./tables.mjs";

const { DialogV2 } = foundry.applications.api;
/** Wages to choose from when no price list is installed. */
const WAGES = [0, 1, 2, 3, 5, 10, 20, 30, 50, 75, 100, 200, 250, 500];
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const options = (list, selected) => list.map(([v, label]) => `<option value="${esc(v)}"${String(v) === String(selected) ? " selected" : ""}>${esc(label)}</option>`).join("");
const loc = key => game.i18n.localize(key);

/** Hire someone, or edit the terms of someone already hired. */
export async function hireDialog(actor, existing = null) {
  const h = existing ?? { name: "", role: "", wage: 1, period: "day", lodging: false, share: "none", morale: 8, loyalty: "steady", henchman: false, notes: "" };
  const offers = existing ? [] : await hirelingOffers();
  const wages = [...new Set([...WAGES, h.wage])].sort((a, b) => a - b);
  const content = `<div class="wwn-auto wwn-dialog">
    ${offers.length ? `<label>${loc("WWN.Hire.offer")} <select name="offer"><option value="">${loc("WWN.Hire.ownTerms")}</option>
      ${offers.map((o, i) => `<option value="${i}">${esc(o.name)} (${o.wage} ${loc("WWN.Hire.perShort")} ${loc(`WWN.HirePeriod.${o.period}`)})</option>`).join("")}</select></label>` : ""}
    <label>${loc("WWN.Hire.name")} <input type="text" name="name" value="${esc(h.name)}"></label>
    <label>${loc("WWN.Hire.role")} <input type="text" name="role" value="${esc(h.role)}"></label>
    <label>${loc("WWN.Hire.wage")} <select name="wage">${options(wages.map(w => [w, w ? `${w} sp` : loc("WWN.Hire.unpaid")]), h.wage)}</select></label>
    <label>${loc("WWN.Hire.period")} <select name="period">${options(["day", "week", "month"].map(p => [p, loc(`WWN.HirePeriod.${p}`)]), h.period)}</select></label>
    <label>${loc("WWN.Hire.share")} <select name="share">${options(SHARES.map(s => [s, loc(`WWN.HireShare.${s}`)]), h.share)}</select></label>
    <label>${loc("WWN.NPC.morale")} <select name="morale">${options(Array.from({ length: 11 }, (_, i) => [i + 2, i + 2]), h.morale)}</select></label>
    <label>${loc("WWN.Hire.loyalty")} <select name="loyalty">${options(LOYALTIES.map(l => [l, loc(`WWN.HireLoyalty.${l}`)]), h.loyalty)}</select></label>
    <label>${loc("WWN.Hire.lodging")} <input type="checkbox" name="lodging"${h.lodging ? " checked" : ""}></label>
    <label>${loc("WWN.Hire.henchman")} <input type="checkbox" name="henchman"${h.henchman ? " checked" : ""}></label>
    <label>${loc("WWN.Journal.notes")} <input type="text" name="notes" value="${esc(h.notes)}"></label>
  </div>`;
  const result = await DialogV2.prompt({
    window: { title: existing ? h.name : loc("WWN.Hire.title"), icon: "fa-solid fa-people-group" },
    position: { width: 440 }, content, rejectClose: false,
    render: (event, dialog) => {
      const form = (dialog.element ?? dialog).querySelector("form") ?? dialog.form;
      const select = form?.querySelector("[name=offer]");
      select?.addEventListener("change", () => {
        const o = offers[select.value];
        if (!o) return;
        const wage = form.querySelector("[name=wage]");
        if (![...wage.options].some(x => Number(x.value) === Number(o.wage))) wage.add(new Option(`${o.wage} sp`, o.wage));
        wage.value = o.wage;
        form.querySelector("[name=period]").value = o.period;
        form.querySelector("[name=role]").value = o.name;
      });
    },
    ok: {
      label: loc(existing ? "WWN.CondUi.save" : "WWN.Hire.hire"),
      callback: (event, button) => {
        const f = button.form.elements;
        return {
          name: f.name.value.trim() || f.role.value.trim() || loc("WWN.Hire.unnamed"), role: f.role.value.trim(),
          wage: Number(f.wage.value), period: f.period.value, share: f.share.value, morale: Number(f.morale.value),
          loyalty: f.loyalty.value, lodging: f.lodging.checked, henchman: f.henchman.checked, notes: f.notes.value
        };
      }
    }
  });
  if (!result) return null;
  if (existing) return updateEntry(actor, "hirelings", existing.id, result);
  return addEntry(actor, "hirelings", { active: true, unpaidDays: 0, ...result });
}

/** An NPC dropped on the sheet joins as a hireling, keeping its Morale and portrait. */
export async function hireActor(actor, npc) {
  if (npc?.type !== "npc" || getList(actor, "hirelings").some(h => h.actorUuid === npc.uuid)) return null;
  await addEntry(actor, "hirelings", {
    name: npc.name, role: npc.system.creatureType, img: npc.img, actorUuid: npc.uuid, morale: npc.system.morale,
    active: true, wage: 0, period: "day", share: "none", loyalty: "steady", unpaidDays: 0
  });
  ui.notifications.info(game.i18n.format("WWN.Hire.joined", { name: npc.name, employer: actor.name }));
  return npc;
}

export async function payHireling(actor, id) {
  const h = getList(actor, "hirelings").find(x => x.id === id);
  if (!h?.wage) return null;
  const { cost, hireling } = payWages(h);
  if (!await spend(actor, cost)) return null;
  await updateEntry(actor, "hirelings", id, { unpaidDays: hireling.unpaidDays, loyaltyLog: logged(h, game.i18n.format("WWN.Hire.paidLog", { cost: silver(cost) })) });
  return postNotice({ actor, label: loc("WWN.Hire.wages"), lines: [game.i18n.format("WWN.Hire.paid", { name: esc(h.name), cost: silver(cost) })] });
}

/** The check after a dangerous adventure: on a failure they will not go again. */
export async function hirelingMorale(actor, id) {
  const h = getList(actor, "hirelings").find(x => x.id === id);
  if (!h) return null;
  const roll = await new Roll("2d6").evaluate();
  const success = moraleHolds(roll.total, h.morale);
  await postCheck({
    actor, roll, label: game.i18n.format("WWN.Hire.moraleLabel", { name: h.name }),
    target: game.i18n.format("WWN.Check.moraleTarget", { value: h.morale }), success,
    successLabel: "WWN.Hire.stays", failureLabel: "WWN.Hire.leaves", hook: "wwn.hirelingMorale", data: { hireling: h.name }
  });
  const text = loc(success ? "WWN.Hire.moraleHeld" : "WWN.Hire.moraleBroke");
  await updateEntry(actor, "hirelings", id, { ...(success ? {} : { active: false }), loyaltyLog: logged(h, text) });
  return success;
}

/** Note something that moved a hireling's loyalty, keeping the last 20. */
function logged(h, text) {
  return [...(h.loyaltyLog ?? []), { text, when: game.time?.worldTime ?? 0 }].slice(-20);
}

/** Raise or lower a hireling's loyalty by a step from the sheet. */
export async function changeLoyalty(actor, id, delta) {
  const h = getList(actor, "hirelings").find(x => x.id === id);
  if (!h) return null;
  const loyalty = loyaltyStep(h.loyalty, delta);
  if (loyalty === h.loyalty) return null;
  const text = game.i18n.format(delta > 0 ? "WWN.Hire.loyaltyUp" : "WWN.Hire.loyaltyDown", { loyalty: loc(`WWN.HireLoyalty.${loyalty}`) });
  return updateEntry(actor, "hirelings", id, { loyalty, loyaltyLog: logged(h, text) });
}

export function hirelingContext(actor) {
  const list = getList(actor, "hirelings").map(h => {
    const owed = wagesOwed(h);
    return {
      ...h, owed: silver(owed), wageText: h.wage ? `${silver(wageOf(h))} ${loc("WWN.Hire.perShort")} ${loc(`WWN.HirePeriod.${h.period}`)}` : "\u2014",
      loyaltyLabel: `WWN.HireLoyalty.${h.loyalty}`, shareLabel: h.share === "none" ? "" : `WWN.HireShare.${h.share}`,
      loyaltyHistory: (h.loyaltyLog ?? []).map(e => e.text).reverse().join("\n")
    };
  });
  const keeper = actor.items.some(i => i.type === "focus" && i.name.toLowerCase().startsWith("henchkeeper"));
  return {
    hirelings: list,
    owedTotal: silver(list.reduce((n, h) => n + h.owed, 0)),
    henchmen: keeper ? { count: list.filter(h => h.henchman && h.active).length, max: henchmenLimit(actor.system.level) } : null
  };
}
