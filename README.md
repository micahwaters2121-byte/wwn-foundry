# Worlds Without Number (Automated) for Foundry VTT

An unofficial, fan-made system for playing *Worlds Without Number* in Foundry VTT V14, built for automation: rolls, Shock, damage, Effort, System Strain and animations happen from the sheet and chat cards.

This system is not affiliated with or endorsed by Sine Nomine Publishing. It contains code only; no rules text from the books. Rules content (classes, foci, spells, gear, creatures) is supplied by separate private content modules.

> Status: early development (phase 1, project skeleton). Nothing playable yet.

## Install

In Foundry's setup screen, go to **Game Systems → Install System** and paste this manifest URL:

```
https://github.com/micahwaters2121-byte/wwn-foundry/releases/latest/download/system.json
```

Foundry will offer updates whenever a new release is published. The repository must be public for Foundry to reach this URL.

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

Push a tag such as `v0.1.0`. The Release workflow lints, tests, builds, zips the system and publishes a GitHub release with `system.json` and `system.zip`. The released manifest's download URL points at that tag, and the `latest` manifest URL above always resolves to the newest release.

## License

Code is MIT licensed. *Worlds Without Number* is a trademark of Sine Nomine Publishing.
