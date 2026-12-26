import { expect, it } from "vitest";
import { FakeItem } from "./fake-world.mjs";

foundry.utils.setProperty ??= (object, path, value) => { (object[path.split(".")[0]] ??= {})[path.split(".")[1]] = value; };
Roll.validate = () => true;
const { magicItem } = await import("../module/gm/treasure.mjs");

it("makes magic armor a point lighter, and leaves shields alone", async () => {
  const add = (name, category, encumbrance) => {
    const item = new FakeItem({ type: "armor", name });
    item.prepare({ category, ac: 13, encumbrance });
    item.toObject = () => ({ name, type: "armor", system: { ...item.system } });
    game.items.push(item);
  };
  add("Test mail", "medium", 2);
  add("Test shield", "shield", 1);
  const content = { tables: [], items: [], abilities: [] };
  const armor = await magicItem(content, "armor");
  expect(armor.data).toMatchObject({ name: "Test mail +1", system: { ac: 14, encumbrance: 1 } });
  const shield = await magicItem(content, "shield");
  expect(shield.data.system.encumbrance).toBe(1);
});
