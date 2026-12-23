/** Hireling wages and limits. Pure functions, no Foundry APIs. */

export const PERIOD_DAYS = { day: 1, week: 7, month: 30 };

/** Wage per period; an employer who houses monthly staff pays half. */
export function wageOf({ wage = 0, period = "day", lodging = false }) {
  return period === "month" && lodging ? wage / 2 : wage;
}

/** Silver owed for the days worked since the last payment. Whole periods only. */
export function wagesOwed(h) {
  const periods = Math.floor((h.unpaidDays ?? 0) / PERIOD_DAYS[h.period ?? "day"] + 1e-6);
  return Math.max(0, periods) * wageOf(h);
}

/** Pay what is owed, or one period ahead when nothing is. */
export function payWages(h) {
  const length = PERIOD_DAYS[h.period ?? "day"];
  const periods = Math.max(1, Math.floor((h.unpaidDays ?? 0) / length + 1e-6));
  return { cost: periods * wageOf(h), hireling: { ...h, unpaidDays: (h.unpaidDays ?? 0) - periods * length } };
}

/** Loyalty from most to least, matching the sheet's choices. */
export const LOYALTY_ORDER = ["devoted", "loyal", "steady", "wavering", "disloyal"];

/** Loyalty moved by `delta` steps (+1 more loyal, -1 less), kept on the ladder. */
export function loyaltyStep(loyalty, delta) {
  const i = Math.max(0, LOYALTY_ORDER.indexOf(loyalty));
  return LOYALTY_ORDER[Math.min(LOYALTY_ORDER.length - 1, Math.max(0, i - delta))];
}

/** Whole wage periods owed. */
export function periodsOwed(h) {
  return Math.max(0, Math.floor((h.unpaidDays ?? 0) / PERIOD_DAYS[h.period ?? "day"] + 1e-6));
}

/**
 * Time passes for everyone in service who draws a wage. Hirelings are only as loyal
 * as their pay buys, so each period owed beyond the first costs a step of loyalty.
 * Henchmen won by the Henchkeeper focus serve without pay and don't lose loyalty for it.
 * @returns the new list; changed entries carry `loyaltyDrop` (steps lost) for the log
 */
export function accrueWages(list, days) {
  return list.map(h => {
    if (!h.active || !(h.wage > 0)) return h;
    const next = { ...h, unpaidDays: (h.unpaidDays ?? 0) + days };
    const before = periodsOwed(h);
    const after = periodsOwed(next);
    const drop = h.henchman ? 0 : Math.max(0, after - Math.max(1, before));
    const loyalty = loyaltyStep(h.loyalty ?? "steady", -drop);
    // Already Disloyal, nothing is lost and nothing is reported.
    if (drop && loyalty !== (h.loyalty ?? "steady")) Object.assign(next, { loyalty, loyaltyDrop: drop });
    return next;
  });
}

/** Henchmen the Henchkeeper focus allows: one per three levels, rounded up. */
export function henchmenLimit(level) {
  return Math.ceil(level / 3);
}
