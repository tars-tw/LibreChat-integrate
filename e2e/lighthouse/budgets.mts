/** Budgets keyed by Lighthouse audit id. */
export type Budgets = Record<string, number>;

/**
 * The numbers live apart from the runner so a fork that ships a heavier client changes this
 * file alone. `total-blocking-time` is asserted at the reference CPU: see `measure.mts`.
 */
const DEFAULT_LCP_BUDGET_MS = 4500;

/**
 * The same page measures ~1 s slower on this fork's CI runner than on upstream's, so the
 * fork's workflow raises the LCP budget here instead of editing the upstream default.
 */
function lcpBudget(): number {
  const override = Number(process.env.LIGHTHOUSE_LCP_BUDGET_MS);
  return Number.isFinite(override) && override > 0 ? override : DEFAULT_LCP_BUDGET_MS;
}

export const BUDGETS: Budgets = {
  'largest-contentful-paint': lcpBudget(),
  'cumulative-layout-shift': 0.1,
  'total-blocking-time': 500,
};
