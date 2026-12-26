import { beforeEach, expect, it, vi } from "vitest";
import "./fake-world.mjs";

const base = vi.fn();
globalThis.Combat = class { async rollInitiative(ids, options) { base(ids, options); } };
const { WwnCombat } = await import("../module/combat/combat.mjs");
const settings = { initiativeMode: "group", hideEnemyInfo: true, messageMode: "blind" };
game.settings.get = (scope, key) => settings[key];
const modes = [];
Roll.prototype.toMessage = async (data, options) => modes.push(options.messageMode);

const fighter = (id, type, disposition, playerOwned) => ({
  id, initiative: null, token: { disposition },
  actor: { type, hasPlayerOwner: playerOwned, getRollData: () => ({}) }
});
const combat = () => {
  const c = new WwnCombat();
  const list = [fighter("ada", "character", 1, true), fighter("wolf", "npc", -1, false)];
  c.combatants = { get: id => list.find(f => f.id === id), filter: fn => list.filter(fn) };
  c.updateEmbeddedDocuments = async () => {};
  return c;
};
beforeEach(() => { modes.length = 0; base.mockClear(); settings.hideEnemyInfo = true; settings.initiativeMode = "group"; });

it("rolls the party's side in public and hidden enemies' to the GM", async () => {
  await combat().rollInitiative(["ada", "wolf"]);
  expect(modes).toEqual(["public", "gm"]);
});
it("uses the roller's own message mode for enemies when nothing is hidden", async () => {
  settings.hideEnemyInfo = false;
  await combat().rollInitiative(["wolf"]);
  expect(modes).toEqual(["blind"]);
});
it("whispers hidden creatures' individual rolls", async () => {
  settings.initiativeMode = "individual";
  await combat().rollInitiative(["ada", "wolf"]);
  expect(base.mock.calls).toEqual([[["ada"], {}], [["wolf"], { messageMode: "gm" }]]);
});
