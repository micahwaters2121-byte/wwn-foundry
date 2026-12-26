/**
 * Item Piles: loot piles, containers, merchants and trading, using WWN coins
 * and prices. Item Piles is system-agnostic and expects each system to bring its profile.
 */
const MODULE_ID = "item-piles";

/** Raise this when the profile changes, so Item Piles applies the new one in existing worlds. */
const PROFILE_VERSION = "1.2.0";

/**
 * Natural attacks are weapon items on creatures but can't be looted. Item Piles
 * matches names exactly; a GM can add more under its Item Filters setting.
 */
const NATURAL_WEAPONS = [
  "Beak", "Bite", "Breath", "Claw", "Claws", "Constrict", "Crush", "Fangs", "Fist", "Fists", "Gaze", "Gore",
  "Hoof", "Hooves", "Horn", "Horns", "Jaws", "Kick", "Pincer", "Pincers", "Slam", "Sting", "Stinger", "Stomp",
  "Tail", "Talon", "Talons", "Tentacle", "Tentacles", "Touch", "Trample", "Tusk", "Tusks", "Unarmed"
];

/** Item types that are part of a character rather than something they carry. */
const NOT_LOOT = ["skill", "focus", "class", "spell", "art", "feature", "background", "package", "heroic"];

const coin = (key, img, exchangeRate, primary = false) => ({
  type: "attribute",
  name: `WWN.Currency.${key}`,
  img: `icons/commodities/currency/${img}`,
  abbreviation: `{#} ${key}`,
  data: { path: `system.currency.${key}` },
  primary,
  exchangeRate
});

/** Things that change hands arrive Stowed, so looted armor isn't worn the moment it is picked up. */
export function stowItem(item) {
  if (item?.system && "location" in item.system) item.system.location = "stowed";
  return item;
}

export const ITEM_PILES_PROFILE = {
  VERSION: PROFILE_VERSION,
  ACTOR_CLASS_TYPE: "npc",
  ITEM_CLASS_LOOT_TYPE: "gear",
  ITEM_CLASS_WEAPON_TYPE: "weapon",
  ITEM_CLASS_EQUIPMENT_TYPE: "armor",
  ITEM_QUANTITY_ATTRIBUTE: "system.quantity",
  // Prices are in silver, the primary coin, per unit: a bundle of 20 arrows sells arrow by arrow.
  ITEM_PRICE_ATTRIBUTE: "system.unitPrice",
  ITEM_FILTERS: [
    { path: "type", filters: NOT_LOOT.join(",") },
    { path: "name", filters: NATURAL_WEAPONS.join(",") }
  ],
  ITEM_SIMILARITIES: ["name", "type"],
  ITEM_TRANSFORMER: stowItem,
  CURRENCIES: [
    coin("gp", "coin-embossed-crown-gold.webp", 10),
    coin("sp", "coin-engraved-moon-silver.webp", 1, true),
    coin("cp", "coin-engraved-waves-copper.webp", 0.1)
  ]
};

/** The Item Piles API, or null when the module is off. */
function api() {
  return game.modules.get(MODULE_ID)?.active ? (game.itempiles?.API ?? null) : null;
}

/**
 * Create a loot pile holding items and coins.
 * @param {object} options
 * @param {string} [options.name]
 * @param {object[]} [options.items]                              item data
 * @param {{cp?:number, sp?:number, gp?:number}} [options.currency]
 * @param {{x:number, y:number}|null} [options.position]          where to drop it; without one only an actor is made
 * @param {string} [options.sceneId]                              defaults to the scene being viewed
 * @returns {Promise<TokenDocument|Actor|null>}  null when Item Piles is off or refused
 */
export async function createLootPile({ name, items = [], currency = {}, position = null, sceneId } = {}) {
  const piles = api();
  if (!piles) return null;
  const { cp = 0, sp = 0, gp = 0 } = currency;
  const label = name || game.i18n.localize("WWN.Loot.pile");
  const options = {
    items: items.map(i => foundry.utils.deepClone(i)),
    actorOverrides: { system: { currency: { cp, sp, gp } } }
  };
  if (position) {
    options.position = { x: position.x, y: position.y };
    options.tokenOverrides = { name: label };
    if (sceneId) options.sceneId = sceneId;
  } else {
    // Item Piles only puts items on a new actor when its token is linked.
    Object.assign(options, { createActor: true, actor: label, tokenOverrides: { name: label, actorLink: true } });
  }
  const made = await piles.createItemPile(options);
  if (!made) return null;
  const pile = await fromUuid(made.tokenUuid ?? made.actorUuid);
  // A pile holding one kind of item is otherwise labelled with that item. This can't be passed as a
  // flag above: on first use Item Piles would copy it to the default that every dropped item follows.
  // The token's own actor needs the name too, because the pile's window is titled with it.
  if (position) {
    const flags = { "item-piles": { data: { showItemName: false } } };
    await pile?.update(pile.actorLink ? { name: label, flags } : { name: label, flags, delta: { name: label, flags } });
  }
  return pile;
}

export function registerItemPiles() {
  CONFIG.WWN.createLootPile = createLootPile;
  Hooks.once(`${MODULE_ID}-ready`, async () => {
    try {
      await game.itempiles.API.addSystemIntegration(ITEM_PILES_PROFILE);
    } catch (err) {
      console.warn("wwn-auto | could not set up Item Piles", err);
    }
  });
}
