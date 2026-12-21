/**
 * Default animations for attacks, spells and arts, as Sequencer database keys.
 * Each list is tried in order and the first key the installed JB2A pack knows is
 * used, so the same table works with the free and the Patreon JB2A modules.
 * An item can name its own key or file path instead (Animation on its sheet).
 */
export const ANIMATIONS = {
  sword: ["jb2a.sword.melee.01.white", "jb2a.shortsword.melee.01.white", "jb2a.melee_generic.slash.01.orange"],
  greatsword: ["jb2a.greatsword.melee.standard.white", "jb2a.sword.melee.01.white"],
  dagger: ["jb2a.dagger.melee.02.white", "jb2a.shortsword.melee.01.white"],
  rapier: ["jb2a.rapier.melee.01.white", "jb2a.sword.melee.01.white"],
  scimitar: ["jb2a.scimitar.melee.01.white", "jb2a.sword.melee.01.white"],
  axe: ["jb2a.handaxe.melee.standard.white", "jb2a.melee_attack.02.battleaxe"],
  greataxe: ["jb2a.greataxe.melee.standard.white", "jb2a.handaxe.melee.standard.white"],
  mace: ["jb2a.mace.melee.01.white", "jb2a.club.melee.01.white"],
  hammer: ["jb2a.warhammer.melee.01.white", "jb2a.mace.melee.01.white"],
  maul: ["jb2a.maul.melee.standard.white", "jb2a.warhammer.melee.01.white"],
  club: ["jb2a.club.melee.01.white", "jb2a.quarterstaff.melee.01.white"],
  staff: ["jb2a.quarterstaff.melee.01.white", "jb2a.club.melee.01.white"],
  spear: ["jb2a.spear.melee.01.white", "jb2a.melee_generic.slash.01.orange"],
  flail: ["jb2a.melee_attack.01.flail", "jb2a.mace.melee.01.white"],
  unarmed: ["jb2a.unarmed_strike.physical.01.blue", "jb2a.melee_generic.creature_attack.fist.001.red"],
  natural: ["jb2a.melee_generic.creature_attack.claw.001.red", "jb2a.melee_generic.slash.01.orange"],
  melee: ["jb2a.melee_generic.slash.01.orange", "jb2a.sword.melee.01.white"],
  bow: ["jb2a.arrow.physical.white", "jb2a.arrow.physical.blue"],
  crossbow: ["jb2a.bolt.physical.orange", "jb2a.arrow.physical.white"],
  thrown: ["jb2a.dagger.throw.01.white", "jb2a.javelin.01.throw", "jb2a.arrow.physical.white"],
  sling: ["jb2a.slingshot", "jb2a.bullet.01.orange", "jb2a.arrow.physical.white"],
  ranged: ["jb2a.arrow.physical.white"],
  // Spells and arts
  fire: ["jb2a.fire_bolt.orange", "jb2a.scorching_ray.01.orange"],
  cold: ["jb2a.ray_of_frost.blue"],
  lightning: ["jb2a.chain_lightning.primary.blue", "jb2a.witch_bolt.blue"],
  death: ["jb2a.toll_the_dead.green.shockwave", "jb2a.eldritch_blast.purple"],
  heal: ["jb2a.healing_generic.400px.green", "jb2a.cure_wounds.400px.blue"],
  ward: ["jb2a.shield.01.complete.01.blue", "jb2a.magic_signs.circle.02.abjuration"],
  teleport: ["jb2a.misty_step.01.blue"],
  darkness: ["jb2a.darkness.black"],
  spellTarget: ["jb2a.magic_missile.purple", "jb2a.energy_strands.range.standard.purple"],
  spellSelf: ["jb2a.magic_signs.circle.02.evocation", "jb2a.cast_generic.01.yellow"],
  artSelf: ["jb2a.magic_signs.circle.02.abjuration", "jb2a.cast_generic.02.blue"]
};

/** Which melee/ranged effect a weapon name suggests. Longer names are checked first. */
const WEAPON_WORDS = [
  // Deluxe names put the size last: "Sword, Great", "Hammer, Great".
  ["greatsword", /great ?sword|sword, great|two-handed sword|claymore|zweihander/],
  ["greataxe", /great ?axe|axe, great|battle ?axe|poleaxe|halberd|glaive|bardiche/],
  ["crossbow", /crossbow|arbalest/],
  ["bow", /bow/],
  ["sling", /sling/],
  ["thrown", /javelin|throwing|dart|thrown/],
  ["rapier", /rapier|estoc/],
  ["scimitar", /scimitar|sabre|saber|falchion|tulwar/],
  ["dagger", /dagger|knife|stiletto|dirk|kris/],
  ["sword", /sword|blade|cutlass/],
  ["maul", /maul|great ?hammer|hammer, great/],
  ["hammer", /hammer/],
  ["axe", /axe|hatchet/],
  ["mace", /mace|morning ?star/],
  ["flail", /flail/],
  ["staff", /staff|quarterstaff/],
  ["club", /club|cudgel|sap|bludgeon/],
  ["spear", /spear|pike|lance|trident|polearm/],
  ["unarmed", /unarmed|fist|punch|cestus|knuckle/]
];

/**
 * Pick the effect category for a weapon attack.
 * @param {{name?:string, skill?:string}|null} weapon  null for a creature's natural attack
 * @param {boolean} melee
 */
export function weaponCategory(weapon, melee = true) {
  if (!weapon) return melee ? "natural" : "ranged";
  const name = (weapon.name ?? "").toLowerCase();
  for (const [category, pattern] of WEAPON_WORDS) if (pattern.test(name)) return category;
  if (weapon.skill === "punch") return "unarmed";
  if (weapon.skill === "shoot" || !melee) return "ranged";
  return "melee";
}

// Each pattern must start a word, so "Mob Justice" isn't cold and "The Inward Eye" isn't a ward.
const SPELL_WORDS = [
  ["heal", /heal|mend|cure|restor|vitality|life/],
  ["fire", /fire|flame|burn|blaze|inferno|ember|scorch|pyre/],
  ["cold", /frost|cold|ice|freez|winter|rime/],
  ["lightning", /lightning|thunder|storm|spark|bolt/],
  ["death", /death|necro|corpse|grave|bone|soul|wither|rot|blight|curse/],
  ["ward", /ward|shield|protect|armor|aegis|bulwark|resilience/],
  ["teleport", /teleport|step|translocat|portal|blink|travel/],
  ["darkness", /dark|shadow|night|gloom/]
];

/**
 * Pick the effect for a spell or art from its name.
 * @param {string} name
 * @param {boolean} hasTargets
 * @param {"spell"|"art"} kind
 */
export function spellCategory(name, hasTargets, kind = "spell") {
  const lower = (name ?? "").toLowerCase();
  for (const [category, pattern] of SPELL_WORDS) {
    if (new RegExp(`\\b(?:${pattern.source})`).test(lower)) return category;
  }
  if (kind === "art") return "artSelf";
  return hasTargets ? "spellTarget" : "spellSelf";
}

/** Effects that play on a token rather than flying from caster to target. */
export const ON_TOKEN = new Set(["heal", "ward", "teleport", "darkness", "spellSelf", "artSelf"]);

/** A file path, as opposed to a Sequencer database key. */
export function isFilePath(value) {
  return /\.(webm|webp|png|gif|mp4|ogg|mp3|wav|flac)$/i.test(value ?? "") || (value ?? "").includes("/");
}
