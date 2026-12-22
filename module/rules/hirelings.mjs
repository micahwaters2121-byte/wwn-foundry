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

/** Time passes for everyone in service who draws a wage. */
export function accrueWages(list, days) {
  return list.map(h => h.active && h.wage > 0 ? { ...h, unpaidDays: (h.unpaidDays ?? 0) + days } : h);
}

/** Henchmen the Henchkeeper focus allows: one per three levels, rounded up. */
export function henchmenLimit(level) {
  return Math.ceil(level / 3);
}
