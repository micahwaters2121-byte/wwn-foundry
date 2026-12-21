/** Origin foci filtering, kept free of Foundry globals for tests. */

/** Keep ordinary foci and origin foci whose ancestry is switched on. */
export function allowedFoci(foci, enabled = {}) {
  return foci.filter(f => !f.system?.origin || enabled[f.system.origin]);
}

/** Ancestry names found among foci, sorted. */
export function ancestries(foci) {
  return [...new Set(foci.map(f => f.system?.origin).filter(Boolean))].sort();
}
