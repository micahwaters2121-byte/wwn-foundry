/**
 * One browser window per user does the automatic work.
 *
 * Foundry's active GM check is per user, so a Gamemaster with two windows open would
 * post automatic cards, apply damage and roll Morale twice. Windows in the same browser
 * share a Web Lock: the window that holds it leads, and the next one takes over when it
 * closes. Windows in different browsers can't see each other's locks and each still lead.
 */
// Until a window asks for the lock (or where Web Locks don't exist), it leads.
let lead = true;

/** Ask for this user's lock. Called at init; the lock is granted long before the world is ready. */
export function claimLeadWindow() {
  if (!globalThis.navigator?.locks) return;
  lead = false;
  const name = `wwn-auto.lead.${game.world?.id ?? game.data?.world?.id}.${game.userId}`;
  navigator.locks.request(name, () => {
    lead = true;
    return new Promise(() => {}); // held until the window closes
  });
}

/** True in the active GM's leading window: the one place automatic work should run. */
export function isLeadGM() {
  return !!game.user?.isActiveGM && lead;
}
