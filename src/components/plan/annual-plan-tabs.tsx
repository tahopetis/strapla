import Link from 'next/link';
import {
  annualPlanTabHref,
  type AnnualPlanSearchParams,
  type AnnualPlanTab,
} from '@/lib/annual-plan-tabs';

/**
 * The annual plan detail page's three views (#173). Plain links with
 * `aria-current`, not client-side tabs: every view has a URL, so refresh,
 * back/forward and bookmarks work without JavaScript, and each link keeps the
 * other query parameters (table filters, page, size) while swapping only `tab`.
 */
export function AnnualPlanTabs({
  annualPlanId,
  activeTab,
  programCount,
  recurringOpsCount,
  searchParams,
}: {
  annualPlanId: string;
  activeTab: AnnualPlanTab;
  programCount: number;
  recurringOpsCount: number;
  searchParams: AnnualPlanSearchParams;
}) {
  const tabs: readonly { id: AnnualPlanTab; label: string }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'programs', label: `Programs (${programCount})` },
    { id: 'recurring-ops', label: `Recurring operations (${recurringOpsCount})` },
  ];

  return (
    <nav aria-label="Annual plan views" className="mb-6 border-b border-slate-200">
      <ul className="flex flex-wrap gap-1 text-sm">
        {tabs.map((tab) => {
          const active = tab.id === activeTab;
          return (
            <li key={tab.id}>
              <Link
                href={annualPlanTabHref(annualPlanId, tab.id, searchParams)}
                aria-current={active ? 'page' : undefined}
                className={
                  active
                    ? '-mb-px inline-block rounded-t border-b-2 border-slate-900 bg-slate-50 px-3 py-2 font-medium text-slate-900'
                    : 'inline-block rounded-t px-3 py-2 text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }
              >
                {tab.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
