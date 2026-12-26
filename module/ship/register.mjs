/** Hooks up ships: documents, sheet, and the way players' orders reach the GM's client. */
import { ShipData } from "../data/actor-ship.mjs";
import { ShipActionData, ShipPartData } from "../data/ship-items.mjs";
import { L, SYSTEM, foeOf, mayCommand } from "./common.mjs";
import { addCrisis, boardingFight, endBattle, endTurn, performAction, resolveCrisis, settleShot, startBattle } from "./battle.mjs";
import { buySupply, payCrew, portDays, quickFight, sailDay } from "./voyage.mjs";
import { WwnShipSheet } from "./sheet.mjs";

/** Orders a player may give. The rest are the GM's. */
const PLAYER_ORDERS = {
  act: (ship, data) => performAction(ship, data),
  endTurn: (ship, data) => endTurn(ship, data),
  boarding: (ship, data) => boardingFight(ship, data),
  buy: (ship, { key }) => buySupply(ship, key),
  pay: (ship, data) => payCrew(ship, data)
};
const GM_ORDERS = {
  start: (ship, { foe, range }) => startBattle(ship, foe ? fromUuidSync(foe) : null, { range }),
  end: ship => endBattle(ship),
  addCrisis: async (ship, { key }) => ({ lines: await addCrisis(ship, key || null) }),
  resolveCrisis: (ship, { id }) => resolveCrisis(ship, id),
  sail: ship => sailDay(ship),
  port: (ship, data) => portDays(ship, data),
  quick: (ship, data) => quickFight(ship, data)
};

/** One order at a time, so two players can't spend the same Command Point. */
let queue = Promise.resolve();
function carryOut({ ship: uuid, kind, data = {}, user: userId }) {
  const run = async () => {
    const user = game.users.get(userId);
    if (kind === "shot") {
      const message = game.messages.get(data.message);
      const target = fromUuidSync(message?.getFlag(SYSTEM, "gunnery")?.targetUuid ?? "");
      if (!target || (!user?.isGM && !(data.action === "hold" && mayCommand(user, target)))) return { error: L("WWN.Ship.warn.notYours") };
      return settleShot(message, data.index, data.action);
    }
    const ship = fromUuidSync(uuid);
    const order = PLAYER_ORDERS[kind] ?? (user?.isGM ? GM_ORDERS[kind] : null);
    if (!ship || !user || !order || !mayCommand(user, ship)) return { error: L("WWN.Ship.warn.notYours") };
    const speaksFor = data.who?.startsWith("office:") || !data.who ? ship : fromUuidSync(data.who);
    if (kind === "act" && !user.isGM && !speaksFor?.testUserPermission(user, "OWNER")) return { error: L("WWN.Ship.warn.notYours") };
    if (!user.isGM && data.opts) delete data.opts.allow;
    return (await order(ship, data)) ?? {};
  };
  const next = queue.then(run);
  queue = next.catch(() => {});
  return next;
}

/**
 * An order from another client. Foundry says who sent it where it can; the
 * payload's own word is never taken for a GM's.
 */
function onQuery(order, { user = null } = {}) {
  const sender = user?.id ?? (typeof user === "string" ? user : null);
  if (!sender && game.users.get(order?.user)?.isGM) return { error: L("WWN.Ship.warn.notYours") };
  return carryOut({ ...order, user: sender ?? order?.user });
}

/** Give an order: do it here for a GM, or ask the GM's client. */
export async function command(ship, kind, data = {}) {
  const order = { ship: ship?.uuid ?? "", kind, data, user: game.user.id };
  let answer;
  if (game.user.isGM) answer = await carryOut(order);
  else {
    const gm = game.users.activeGM;
    if (!gm) return ui.notifications.warn(L("WWN.Ship.warn.noGM"));
    answer = await gm.query(`${SYSTEM}.ship`, order, { timeout: 30000 }).catch(err => {
      console.warn("wwn-auto | The GM's client did not answer the ship's order.", err);
      return { error: L("WWN.Ship.warn.noGM") };
    });
  }
  if (answer?.error) ui.notifications.warn(answer.error);
  return answer;
}

export function registerShips() {
  CONFIG.Actor.dataModels.ship = ShipData;
  Object.assign(CONFIG.Item.dataModels, { shipPart: ShipPartData, shipAction: ShipActionData });
  foundry.applications.apps.DocumentSheetConfig.registerSheet(Actor, SYSTEM, WwnShipSheet, {
    types: ["ship"], makeDefault: true, label: "WWN.Sheet.ship"
  });
  if (CONFIG.queries) CONFIG.queries[`${SYSTEM}.ship`] = onQuery;

  Hooks.on("renderChatMessageHTML", (message, html) => {
    const data = message.getFlag(SYSTEM, "gunnery");
    if (!data) return;
    const target = fromUuidSync(data.targetUuid);
    if (!game.user.isGM) html.querySelectorAll(".gm-only").forEach(el => el.remove());
    const mayHold = target && mayCommand(game.user, target);
    for (const button of html.querySelectorAll("[data-ship-shot]")) {
      const action = button.dataset.shipShot;
      if (!game.user.isGM && !(action === "hold" && mayHold)) {
        button.remove();
        continue;
      }
      button.addEventListener("click", event => {
        event.preventDefault();
        command(target, "shot", { message: message.id, index: Number(button.dataset.index), action });
      });
    }
  });

  // The crew, the enemy and the ship's gear live outside the ship's own data.
  const redraw = foundry.utils.debounce(changed => {
    for (const app of foundry.applications.instances.values()) {
      if (!(app instanceof WwnShipSheet) || !app.rendered) continue;
      const ship = app.document;
      if (ship.system.roster.some(r => r.uuid === changed.uuid) || foeOf(ship) === changed) app.render();
    }
  }, 50);
  Hooks.on("updateActor", redraw);
  Hooks.on("deleteActor", redraw);
}
