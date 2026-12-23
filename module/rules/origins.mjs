/** Optional content filtering, kept free of Foundry globals for tests. */

/** Keep items that belong to no optional rule, or to one that is switched on. */
export function allowedOptions(items, enabled = {}) {
  return items.filter(i => !i.system?.option || enabled[i.system.option]);
}

/** Every optional rule among the items, with what it adds: [{name, items}]. */
export function optionGroups(items) {
  const groups = new Map();
  for (const i of items) {
    const name = i.system?.option;
    if (!name) continue;
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(i.name);
  }
  return [...groups].map(([name, names]) => ({ name, items: [...new Set(names)] })).sort((a, b) => a.name.localeCompare(b.name));
}

/** Keep ordinary foci and origin foci whose ancestry is switched on. */
export function allowedFoci(foci, enabled = {}) {
  return foci.filter(f => !f.system?.origin || enabled[f.system.origin]);
}

/** Ancestry names found among foci, sorted. */
export function ancestries(foci) {
  return [...new Set(foci.map(f => f.system?.origin).filter(Boolean))].sort();
}
