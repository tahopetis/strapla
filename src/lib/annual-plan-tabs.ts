/**
 * URL helpers for the annual plan detail page's three views (#173).
 *
 * The selected tab, the table state (filters/page/size) and the flash message
 * all live in the query string, so every tab is a bookmarkable URL and the back
 * button restores the view. The page itself only renders the active panel; the
 * helpers keep the URL rewriting rules in one framework-free place. Tab links
 * preserve every other parameter (including an active flash), while a
 * server-action return path drops the old flash before `finishWith` appends
 * the next message.
 */

export const ANNUAL_PLAN_TABS = ['overview', 'programs', 'recurring-ops'] as const;
export type AnnualPlanTab = (typeof ANNUAL_PLAN_TABS)[number];

export type AnnualPlanSearchParams = Record<string, string | string[] | undefined>;

function isAnnualPlanTab(value: string | null | undefined): value is AnnualPlanTab {
  return value !== null && value !== undefined && (ANNUAL_PLAN_TABS as readonly string[]).includes(value);
}

/** First value of a possibly repeated query parameter. */
export function firstSearchParam(
  value: string | string[] | null | undefined,
): string | undefined {
  return Array.isArray(value) ? value[0] : (value ?? undefined);
}

/** Reads the `tab` query parameter; missing, repeated and unknown values fall back to Overview. */
export function resolveAnnualPlanTab(value: string | string[] | null | undefined): AnnualPlanTab {
  const raw = firstSearchParam(value);
  return isAnnualPlanTab(raw) ? raw : 'overview';
}

function annualPlanPath(
  planId: string,
  tab: AnnualPlanTab,
  searchParams: AnnualPlanSearchParams | URLSearchParams,
  excludedKeys: ReadonlySet<string>,
): string {
  const params = new URLSearchParams();
  params.set('tab', tab);
  const entries =
    searchParams instanceof URLSearchParams
      ? Array.from(searchParams.entries())
      : Object.entries(searchParams).flatMap(([key, value]) => {
          if (value === undefined) return [];
          if (Array.isArray(value)) return value.map((item) => [key, item] as const);
          return [[key, value] as const];
        });
  for (const [key, value] of entries) {
    if (key === 'tab' || excludedKeys.has(key)) continue;
    params.append(key, value);
  }
  return `/plan/annual/${planId}?${params.toString()}`;
}

const FLASH_KEYS: ReadonlySet<string> = new Set(['message', 'error']);
const NO_EXCLUDED_KEYS: ReadonlySet<string> = new Set();

/** Link to one tab, keeping every other query parameter (filters, page, flash). */
export function annualPlanTabHref(
  planId: string,
  tab: AnnualPlanTab,
  searchParams: AnnualPlanSearchParams = {},
): string {
  return annualPlanPath(planId, tab, searchParams, NO_EXCLUDED_KEYS);
}

/**
 * The current page URL to post back as `returnTo`: active tab plus table
 * state, with any previous flash message removed so the next redirect starts
 * clean.
 */
export function annualPlanReturnToHref(
  planId: string,
  tab: AnnualPlanTab,
  searchParams: AnnualPlanSearchParams = {},
): string {
  return annualPlanPath(planId, tab, searchParams, FLASH_KEYS);
}

/**
 * Turns a submitted `returnTo` into a safe redirect for this annual plan only.
 * A missing, foreign or malformed value falls back to the action's own tab, so
 * a tampered hidden field can never redirect off-plan. The flash keys are
 * dropped because `finishWith` appends the new message.
 */
export function safeAnnualPlanReturnTo(
  raw: unknown,
  planId: string,
  fallbackTab: AnnualPlanTab,
): string {
  const base = `/plan/annual/${planId}`;
  let tab: AnnualPlanTab = fallbackTab;
  let params = new URLSearchParams();

  if (typeof raw === 'string' && (raw === base || raw.startsWith(`${base}?`))) {
    try {
      const candidate = new URL(raw, 'http://strapla.local');
      if (candidate.origin === 'http://strapla.local' && candidate.pathname === base) {
        const requested = candidate.searchParams.get('tab');
        if (isAnnualPlanTab(requested)) tab = requested;
        candidate.searchParams.delete('tab');
        candidate.searchParams.delete('message');
        candidate.searchParams.delete('error');
        params = candidate.searchParams;
      }
    } catch {
      // Malformed URL: keep the fallback plan and tab.
    }
  }

  return annualPlanPath(planId, tab, params, FLASH_KEYS);
}
