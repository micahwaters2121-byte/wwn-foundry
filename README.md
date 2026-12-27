# Worlds Without Number (Automated) for Foundry VTT

An unofficial, fan-made system for playing *Worlds Without Number* in Foundry VTT V14, built for automation: rolls, Shock, damage, Effort, System Strain and animations happen from the sheet and chat cards.

> **Fan-made, for private use only.** This is an unofficial fan project. It is not affiliated with, endorsed by, or sponsored by Sine Nomine Publishing, and it is not for sale. You need your own copy of *Worlds Without Number* to play.

The system contains code only, with no rules text from the books. Rules content (classes, foci, spells, gear, creatures) comes from separate private content modules that are not distributed here.

> Status: alpha. Playable and tried out in a live V14 world, but expect fixes and changes between releases. Back up your world before you update.

## Install

In Foundry's setup screen, go to **Game Systems → Install System** and paste this manifest URL:

```
https://github.com/micahwaters2121-byte/wwn-foundry/releases/latest/download/system.json
```

Foundry will offer updates whenever a new release is published. The repository must be public for Foundry to reach this URL.

## Animations

With the Sequencer module and a JB2A module (free or Patreon) enabled, attacks,
spells and arts play animations automatically. The effect is picked from the item's
name (a crossbow fires a bolt, a greatsword swings a greatsword). To choose a
different effect or add a sound (for example from PSFX), open the item and fill in
its Animation fields with a Sequencer database key or a file path. Players can turn
animations off for themselves in the system settings.

## Calendar, travel and dungeon turns

A bar across the top of the screen shows the date, time and weather. Click the date
for the full calendar. The GM can choose the calendar and climate, or write a custom
calendar, from the gear in that window. The party and dungeon buttons open:

- **The party sheet.** Its Travel tab spends the day (travel, forage, scout) and makes
  camp, using up supplies and rolling encounter checks from each region's table. When
  an encounter comes up, the clock stops at that hour; press the button again to go on.
- **Dungeon turns.** Counts ten-minute turns, rolls encounter checks on schedule, and
  burns down torches and lanterns taken from each character's inventory.

Modules and macros can use `game.wwn.time`:

```js
game.wwn.time.format();                                    // "Tuesday, 22 December 2026, 1:05 PM"
await game.wwn.time.advance({ days: 3 }, { reason: "crafting" });  // GM only
Hooks.on("wwn.timePassed", ({ seconds, days, from, to, reason }) => {});
```

`wwn.timePassed` doesn't fire when the GM corrects the date, so use it, not
`updateWorldTime`, to measure elapsed time.

## Grappling, hazards and chases

- **Shove and Grapple** are on the Combat tab, on creature sheets and in Token Action HUD. Target one foe and attack; a hit does no damage, and its card offers the opposed check. A grapple marks both sides, hurts the one held at the end of each round, and adds actions to break free, drag or throw, and let go.
- **The Hazards tab** of the GM tools (Shift+G) rolls falls, suffocation and poison for the selected tokens, and a chase when the party runs from them. Damage lands from the chat card and can be undone.

## Ships

Create an actor of type **Ship** for a vessel the party sails or fights.

- **Crew, hull and hold.** Drop characters on the sheet to bring them aboard, then give out the five officer posts. Drop ship weapons and fittings on it to equip her. Armor Class, hit points, Grace, speed, cargo space, Crew Strength and monthly pay are worked out for you.
- **Voyages.** "Sail for a day" rolls for events, feeds the crew, wears the ship and moves the calendar. "Time in port" covers rest, repairs, maintenance and refits, and pays from the ship's chest.
- **Battles.** Pick an enemy ship and a starting range. The sheet tracks whose turn it is, Command Points, range, grapples and crises, and rolls each officer's actions. Weapon hits land from the chat card and can be undone.
- **Players** give orders from the sheet for the characters they play, or for unnamed officers when they own the ship. A GM must be online, because the GM's client carries them out.

Applied by hand: naval spells, what a hero does with their own action, hit points heroes lose in a boarding fight, and sickness at sea. A ship fights one enemy at a time.

Ship types, weapons, fittings, ship actions and event tables come from a content module, or you can make your own items and tables. Tables are found by the flag `flags.wwn-auto.shipTable`: `crises`, `events`, `encounters` or `quick`.

## Supported modules

Support for these is built in. Turn the module on and it works; no extra system module is needed.

- **Token Action HUD Core** (2.x): attacks, combat actions, spells, arts, checks, gear, effects and rests beside the selected token. Right-click an item to open it. Clicking carried gear switches it between Readied and Stowed.
- **Item Piles**: loot piles, containers and merchants use the item's cost in silver and gold, silver and copper coins. Looted gear arrives Stowed.
- **Carousel Combat Tracker**: portraits show WWN stats, and "Hide enemy information" applies to them.

The GM can make a reaction roll for the selected creatures from Token Action HUD or from Foundry's own token HUD.

## GM tools

Press Shift+G, or use the wizard-hat button in the token controls, for the GM tools window: a reference screen, sandbox generators, treasure, a creature builder and factions. The tables and assets come from a content module, or from your own tables and items carrying the same `flags.wwn-auto` flags.

## Optional content and grittier rules

Content modules can add extra classes, foci, equipment and ancestries that not every campaign wants. They stay hidden until the GM ticks them under Game Settings → Optional content.

The system settings also have grittier healing and magic rules: slow healing, maiming wounds, more System Strain, slower magic, pacifist magic, and a low-magic or no-magic world. All of them are off by default. The magic level only limits what the builder and level-up screen offer; it doesn't change characters that already exist.

## Development

Requires Node 24.

```
npm install
npm run lint
npm test
npm run build          # builds dist/ at the version in system.json
npm run build -- 0.1.0 # builds dist/ for release 0.1.0
```

To test locally, symlink `dist/wwn-auto` (or the repository itself) into your Foundry `Data/systems/` folder.

## Releasing

Either open **Actions → Release → Run workflow** on GitHub and enter a version such as `0.1.0`, or push a tag such as `v0.1.0`. The Release workflow lints, tests, builds, zips the system and publishes a GitHub release with `system.json` and `system.zip`. The released manifest's download URL points at that tag, and the `latest` manifest URL above always resolves to the newest release.

## Legal

*Worlds Without Number* is a trademark of Sine Nomine Publishing. This is an unofficial, fan-made project for private use only. It is not affiliated with, endorsed by, or sponsored by Sine Nomine Publishing, and it is not for sale. Please support the official books.

What this system contains:

- **Game mechanics only.** It implements the rules from the free edition of *Worlds Without Number* as code (how saves, attacks, Shock, Effort, System Strain and encumbrance are calculated). Kevin Crawford has publicly said the mechanics of his games are free to use in compatible products, while the setting remains his. The ship rules and the optional grittier rules go beyond the free edition; they too are code only.
- **No text, art, tables or setting material** from any edition of the book.
- **No Deluxe edition content.** Material that appears only in the Deluxe edition, and all item, spell and creature data, lives in separate private modules that are not distributed with this system.

## License

All rights reserved. You may view the source and install the system for personal, non-commercial play; copying, modifying, redistributing or selling it is not permitted. See [LICENSE](LICENSE). *Worlds Without Number* is a trademark of Sine Nomine Publishing.

The title font, [Germania One](https://fonts.google.com/specimen/Germania+One), is used under the SIL Open Font License; its license is in `fonts/`. The banner scenes in `assets/` were drawn for this system.
