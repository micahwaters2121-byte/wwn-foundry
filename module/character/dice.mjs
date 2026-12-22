/**
 * Dice style per character, for Ripper's Polyhedron. The module stores a theme
 * on the actor and adds its own picker to the sheet's header menu; the sheet
 * button opens that same picker.
 */
const POLYHEDRON = "polyhedron-3d-dice";

export const hasPolyhedron = () => !!game.modules.get(POLYHEDRON)?.active;

export function openDiceStyle(sheet) {
  const controls = [];
  Hooks.callAll("getHeaderControlsActorSheetV2", sheet, controls);
  const control = controls.find(c => String(c.label).startsWith(POLYHEDRON));
  if (control) return control.onClick?.call(sheet);
  return ui.notifications.warn(game.i18n.localize("WWN.Dice.unavailable"));
}
