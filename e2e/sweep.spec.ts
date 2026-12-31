import { expect, test, type Locator, type Page } from '@playwright/test';
import { rowByText } from './support/dialogs';
import { annualPlanTabs, openAnnualPlanTab } from './support/plan-views';

/**
 * Read-only render sweep (@t3): every authenticated route renders its heading
 * and real portfolio data from the foundation, and the unauthenticated
 * boundaries redirect or answer JSON. No route here writes; detail pages are
 * reached through the links that lead to them so the foundation's own records
 * decide the ids. The report pages assert only that the CSV/XLSX controls exist
 * — reports.spec.ts already covers the downloads themselves.
 *
 * The signed-in tests reuse the foundation's storageState; the boundary tests
 * describe starts from a blank one.
 */

/** The project baseURL, for APIRequestContext calls. */
function baseURL(): string {
  return test.info().project.use.baseURL ?? 'http://127.0.0.1:3000';
}

/** The CSV/XLSX control is a link on plain reports and a button when the report carries custom-field columns. */
function exportControl(page: Page, label: string): Locator {
  return page
    .getByRole('link', { name: label, exact: true })
    .or(page.getByRole('button', { name: label, exact: true }));
}

test('sweeps the planning routes with real portfolio data @t3', async ({ page }) => {
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
  await expect(page.getByText(/Portfolio health for IT Strategic Plan 2026–2030/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Plan versus execution' })).toBeVisible();

  await page.goto('/plan');
  await expect(page.getByRole('heading', { name: 'Plan', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'IT Strategic Plan 2026–2030', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Five-year envelope' })).toBeVisible();

  await page.goto('/plan/strategic');
  await expect(page.getByRole('heading', { name: 'Strategic plan & initiatives' })).toBeVisible();
  // Initiatives are register rows now: identity is the row text, not a heading.
  await expect(rowByText(page, 'SI-01 · Digital Workplace')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Plan details' })).toBeVisible();
  // The archived-plans list is reachable from the plan navigation before any
  // plan is archived; its own heading and empty state are the content at this
  // point in the shared run (the succession tier archives later).
  await page.getByRole('link', { name: 'Archived plans' }).click();
  await expect(page.getByRole('heading', { name: 'Archived plans', exact: true })).toBeVisible();
  await expect(page.getByText('No archived strategic plans.').first()).toBeVisible();

  await page.goto('/plan/annual');
  await expect(
    page.getByRole('heading', { name: 'Annual plans', exact: true, level: 1 }),
  ).toBeVisible();
  await expect(page.locator('tbody tr', { hasText: 'FY2027' }).getByText('closed')).toBeVisible();
  await expect(page.locator('tbody tr', { hasText: 'FY2028' })).toBeVisible();

  // Annual detail → the program thread it links to.
  await page.locator('tbody tr', { hasText: 'FY2028' }).getByRole('link', { name: 'Open' }).click();
  await expect(page.getByRole('heading', { name: 'FY2028 annual plan', exact: true })).toBeVisible();
  // #173: the page opens on Overview; Programs and Recurring operations are
  // separate URL-driven tabs.
  const tabs = annualPlanTabs(page);
  await expect(tabs.getByRole('link', { name: 'Overview', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.getByRole('heading', { name: 'Budget revisions' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Carry-in receipts' })).toBeVisible();
  await openAnnualPlanTab(page, 'programs');
  // Programs are one register table: the row carries the program identity.
  await expect(
    rowByText(page, 'PRG-2028-001 · Workplace Modernisation 2028'),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Annual programs' })).toBeVisible();
  await openAnnualPlanTab(page, 'recurring-ops');
  await expect(page.getByRole('heading', { name: 'Recurring operations' })).toBeVisible();

  // Tabs are bookmarkable: an unknown tab falls back to Overview, and a tab
  // link keeps the other query parameters while swapping only `tab`.
  const fy2028Url = new URL(page.url()).pathname;
  await page.goto(`${fy2028Url}?tab=not-a-tab`);
  await expect(tabs.getByRole('link', { name: 'Overview', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await page.goto(`${fy2028Url}?tab=recurring-ops&keep=1`);
  await expect(tabs.getByRole('link', { name: /^Recurring operations/ })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await tabs.getByRole('link', { name: 'Overview', exact: true }).click();
  await expect(page).toHaveURL(/tab=overview/);
  await expect(page).toHaveURL(/keep=1/);

  await page.goto('/plan/annual');
  await page.getByRole('link', { name: 'FY2028 PRG-2028-001' }).click();
  await expect(page.getByRole('heading', { name: /^PRG-2028-001 · / })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Program thread' })).toBeVisible();
  await expect(page.getByText(/program thread FY/)).toBeVisible();

  // The closed FY2027 close page keeps its signed snapshot.
  await page.goto('/plan/annual');
  await Promise.all([
    page.waitForURL(/\/plan\/annual\/[0-9a-f-]+$/),
    page.locator('tbody tr', { hasText: 'FY2027' }).getByRole('link', { name: 'Open' }).click(),
  ]);
  const fy2027Url = page.url();
  await expect(page.getByRole('heading', { name: 'FY2027 annual plan', exact: true })).toBeVisible();
  await page.goto(`${fy2027Url}/close`);
  await expect(page.getByRole('heading', { name: 'Close FY2027', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Fiscal year closed' })).toBeVisible();
  await expect(page.getByText('E2E-CLOSE-FY2027').first()).toBeVisible();

  // Recurring-ops execution detail for the FY2027 item.
  await page.goto(fy2027Url);
  await openAnnualPlanTab(page, 'recurring-ops');
  await page.getByRole('link', { name: 'Open commitments & spend' }).first().click();
  await expect(page.getByRole('heading', { name: /^FY2027 · / })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Budget and execution' })).toBeVisible();

  // Project register → project detail → allocation detail.
  await page.goto('/plan/projects');
  await expect(page.getByRole('heading', { name: 'Projects', exact: true })).toBeVisible();
  await expect(page.locator('tbody tr', { hasText: 'PRJ-2027-001' })).toBeVisible();
  await page
    .locator('tbody tr', { hasText: 'PRJ-2027-001' })
    .getByRole('link', { name: 'Open' })
    .click();
  await expect(page.getByRole('heading', { name: /^PRJ-2027-001 · / })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Change history' })).toBeVisible();

  await page.getByRole('link', { name: 'Open commitments & spend' }).first().click();
  await expect(page.getByRole('heading', { name: /allocation · / })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Allocation and execution' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Commitment entries' })).toBeVisible();

  // Opening balances and the import wizard.
  await page.goto('/plan/opening-balances');
  await expect(page.getByRole('heading', { name: 'Opening balances', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Control totals and sign-off' })).toBeVisible();
  await expect(page.getByText(/E2E opening balances sign-off/)).toBeVisible();

  await page.goto('/plan/opening-balances/import');
  await expect(page.getByRole('heading', { name: 'Opening-balance import', exact: true })).toBeVisible();
  await expect(page.getByText(/close figures into IT Strategic Plan/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Import wizard' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Load order' })).toBeVisible();
});

test('sweeps reports, administration and help routes @t3', async ({ page }) => {
  await page.goto('/reports');
  await expect(page.getByRole('heading', { name: 'Reports', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Exports and print views' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open report' }).first()).toBeVisible();
  const divisionCard = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Division budget and spend', exact: true }) });
  await expect(divisionCard).toBeVisible();
  await expect(divisionCard.getByRole('link', { name: 'Open report' })).toHaveAttribute(
    'href',
    '/reports/division',
  );

  await page.goto('/reports/si-five-year');
  await expect(page.getByRole('heading', { name: 'SI five-year view', exact: true })).toBeVisible();
  await expect(page.getByText('SI-01', { exact: true }).first()).toBeVisible();
  await expect(exportControl(page, 'CSV').first()).toBeVisible();
  await expect(exportControl(page, 'XLSX').first()).toBeVisible();

  await page.goto('/reports/annual-plan');
  await expect(page.getByRole('heading', { name: 'Annual plan by SI and program' })).toBeVisible();
  await expect(
    page.locator('tbody tr', { hasText: 'SI-01 · PRG-2027-001' }).first(),
  ).toBeVisible();
  await expect(exportControl(page, 'CSV').first()).toBeVisible();
  await expect(exportControl(page, 'XLSX').first()).toBeVisible();

  await page.goto('/reports/project-register');
  await expect(page.getByRole('heading', { name: 'Project register', exact: true })).toBeVisible();
  await expect(page.locator('tbody tr', { hasText: 'PRJ-2027-001' }).first()).toBeVisible();
  await expect(exportControl(page, 'CSV').first()).toBeVisible();
  await expect(exportControl(page, 'XLSX').first()).toBeVisible();

  await page.goto('/reports/budget-vs-actual');
  await expect(page.getByRole('heading', { name: 'Budget versus actual' })).toBeVisible();
  await expect(
    page.locator('tbody tr', { hasText: 'SI-01 · PRG-2027-001' }).first(),
  ).toBeVisible();
  await expect(exportControl(page, 'CSV').first()).toBeVisible();
  await expect(exportControl(page, 'XLSX').first()).toBeVisible();

  await page.goto('/reports/division');
  await expect(
    page.getByRole('heading', { name: 'Division budget and spend', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Budget owned', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Projects run', exact: true })).toBeVisible();
  await expect(page.locator('tbody tr', { hasText: 'Unassigned' }).first()).toBeVisible();
  await expect(exportControl(page, 'CSV').first()).toBeVisible();
  await expect(exportControl(page, 'XLSX').first()).toBeVisible();

  await page.goto('/admin');
  await expect(page.getByRole('heading', { name: 'Administration', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Signed in as' })).toBeVisible();
  await expect(page.getByText('e2e-owner@strapla.test', { exact: true })).toBeVisible();

  await page.goto('/admin/members');
  await expect(page.getByRole('heading', { name: 'Members', exact: true })).toBeVisible();
  await expect(
    page.locator('tbody').getByText('e2e-owner@strapla.test', { exact: true }),
  ).toBeVisible();
  await expect(page.locator('tbody').getByText('this is you', { exact: true })).toBeVisible();

  await page.goto('/admin/audit');
  await expect(page.getByRole('heading', { name: 'Audit trail', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Entries', exact: true })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Table filters' })).toBeVisible();
  await expect(page.locator('tbody tr').first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Export CSV' })).toBeVisible();

  await page.goto('/admin/custom-fields');
  await expect(page.getByRole('heading', { name: 'Custom fields', exact: true })).toBeVisible();
  await expect(page.getByText('Procurement method').first()).toBeVisible();
  await expect(page.getByRole('list', { name: 'Active fields' }).first()).toBeVisible();

  await page.goto('/admin/spend-categories');
  await expect(
    page.getByRole('heading', { name: 'Spend categories', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('list', { name: 'Spend categories' })).toBeVisible();

  await page.goto('/admin/settings');
  await expect(page.getByRole('heading', { name: 'Instance settings', exact: true })).toBeVisible();
  await expect(page.locator('input[name="timeZone"]')).toHaveValue('Asia/Jakarta');
  await expect(page.locator('select[name="minorUnits"]')).toHaveValue('0');

  await page.goto('/help');
  await expect(page.getByRole('heading', { name: 'Help & user guide', exact: true })).toBeVisible();
  await expect(page.getByText('Is there a default username or password?')).toBeVisible();

  await page.goto('/funding');
  await expect(page.getByRole('heading', { name: 'Funding', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Project year allocations' })).toBeVisible();
});

test('filters, paginates, sticks and prints the shared data tables @t3', async ({ page }) => {
  // ---- Auto-derived dropdown, URL state and Clear on the annual plans list.
  await page.goto('/plan/annual');
  const plansCard = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Annual plans', exact: true }) });
  const planFilters = plansCard.getByRole('group', { name: 'Table filters' });
  await expect(planFilters).toBeVisible();
  await expect(planFilters.getByLabel('Status')).toBeVisible();
  await planFilters.getByLabel('Status').selectOption('closed');
  await expect(page).toHaveURL(/annual-plans\.status=closed/);
  await expect(plansCard.locator('tbody tr:visible')).toHaveCount(1);
  await expect(plansCard.locator('tbody tr:visible')).toContainText('FY2027');
  await planFilters.getByRole('button', { name: 'Clear' }).click();
  await expect(page).not.toHaveURL(/annual-plans\.status/);
  await expect(plansCard.locator('tbody tr:visible').first()).toBeVisible();

  // ---- Multi-table page: each table has its own URL slice and filter state.
  await page.goto('/reports/annual-plan');
  const programCard = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Annual programs', exact: true }) });
  const recurringCard = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Recurring operations', exact: true }) });
  await expect(programCard.getByLabel('Search')).toBeVisible();
  await expect(recurringCard.getByLabel('Search')).toBeVisible();
  const recurringRowsBefore = await recurringCard.locator('tbody tr:visible').count();
  expect(recurringRowsBefore).toBeGreaterThan(0);
  await programCard.getByLabel('Search').fill('zzz-no-such-program-174');
  await expect(page).toHaveURL(/report-programs\.q=zzz-no-such-program-174/);
  await expect(programCard.getByText('No rows match the current filters.')).toBeVisible();
  await expect(recurringCard.locator('tbody tr:visible')).toHaveCount(recurringRowsBefore);
  await programCard.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page).not.toHaveURL(/report-programs\.q/);

  // ---- Opening balances has several independent tables on one page.
  await page.goto('/plan/opening-balances');
  const initiativesCard = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Initiatives — envelope reconciliation' }) });
  const openingProjectsCard = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Projects — opening position' }) });
  await expect(initiativesCard.getByLabel('Search')).toBeVisible();
  await expect(openingProjectsCard.getByLabel('Search')).toBeVisible();
  const openingProjectRows = await openingProjectsCard.locator('tbody tr:visible').count();
  expect(openingProjectRows).toBeGreaterThan(0);
  await initiativesCard.getByLabel('Search').fill('zzz-no-such-initiative');
  await expect(page).toHaveURL(/opening-initiatives\.q=zzz-no-such-initiative/);
  await expect(initiativesCard.getByText('No rows match the current filters.')).toBeVisible();
  await expect(openingProjectsCard.locator('tbody tr:visible')).toHaveCount(openingProjectRows);
  await initiativesCard.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page).not.toHaveURL(/opening-initiatives\.q/);

  // ---- Division report has two tables with separate filter slices.
  await page.goto('/reports/division');
  const budgetOwnedCard = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Budget owned', exact: true }) });
  const projectsRunCard = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Projects run', exact: true }) });
  await expect(budgetOwnedCard.getByLabel('Search')).toBeVisible();
  await expect(projectsRunCard.getByLabel('Search')).toBeVisible();
  const projectsRunRows = await projectsRunCard.locator('tbody tr:visible').count();
  expect(projectsRunRows).toBeGreaterThan(0);
  await budgetOwnedCard.getByLabel('Search').fill('zzz-no-such-owner');
  await expect(page).toHaveURL(/division-budget-owned\.q=zzz-no-such-owner/);
  await expect(budgetOwnedCard.getByText('No rows match the current filters.')).toBeVisible();
  await expect(projectsRunCard.locator('tbody tr:visible')).toHaveCount(projectsRunRows);
  await budgetOwnedCard.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page).not.toHaveURL(/division-budget-owned\.q/);

  // ---- Budget versus actual has the programs table and, when reserves exist,
  // the post-close reserves table; they filter independently.
  await page.goto('/reports/budget-vs-actual');
  const actualFilters = page.getByRole('group', { name: 'Table filters' });
  await expect(actualFilters.first().getByLabel('Search')).toBeVisible();
  const reserveTables = page.locator('.data-table-scroll');
  const hasReserveTable = (await reserveTables.count()) > 1;
  const reserveRowsBefore = hasReserveTable
    ? await reserveTables.nth(1).locator('tbody tr:visible').count()
    : 0;
  await actualFilters.first().getByLabel('Search').fill('zzz-no-such-program');
  await expect(page).toHaveURL(/report-budget-vs-actual\.q=zzz-no-such-program/);
  await expect(page.getByText('No rows match the current filters.')).toBeVisible();
  if (hasReserveTable) {
    await expect(reserveTables.nth(1).locator('tbody tr:visible')).toHaveCount(reserveRowsBefore);
  }
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page).not.toHaveURL(/report-budget-vs-actual\.q/);

  // ---- Report table: 25-row pagination, back/forward, sticky header, search,
  // whole-report totals and print showing every filtered row across pages.
  await page.goto('/reports/project-register');
  const table = page.locator('.report-body table').first();
  const reportFilters = page.getByRole('group', { name: 'Table filters' });
  const reportSearch = reportFilters.getByLabel('Search');
  await expect(reportSearch).toBeVisible();
  const pager = page.getByRole('group', { name: 'Pagination' });
  await expect(pager).toBeVisible();
  await expect(table.locator('tbody tr:visible')).toHaveCount(25);
  const scrollBox = await table.evaluate((element) => {
    const parent = element.parentElement;
    if (!parent) return null;
    const style = getComputedStyle(parent);
    return { overflowY: style.overflowY, maxHeight: style.maxHeight };
  });
  expect(scrollBox?.overflowY).toBe('auto');
  expect(scrollBox?.maxHeight).not.toBe('none');

  // Page-size selector is URL state; choosing 10 shrinks the page, 25 clears it.
  const sizeSelect = page.getByLabel('Rows per page');
  await sizeSelect.selectOption('10');
  await expect(page).toHaveURL(/report-project-register\.size=10/);
  await expect(table.locator('tbody tr:visible')).toHaveCount(10);
  await sizeSelect.selectOption('25');
  await expect(page).not.toHaveURL(/report-project-register\.size=/);
  await expect(table.locator('tbody tr:visible')).toHaveCount(25);

  const firstCode = table.locator('tbody tr:visible').first().locator('td').first().locator('p').first();
  const firstPageFirstCode = await firstCode.innerText();
  await pager.getByRole('button', { name: '2', exact: true }).click();
  await expect(page).toHaveURL(/report-project-register\.page=2/);
  const secondPageFirstCode = await table
    .locator('tbody tr:visible')
    .first()
    .locator('td')
    .first()
    .locator('p')
    .first()
    .innerText();
  expect(secondPageFirstCode).not.toBe(firstPageFirstCode);
  await page.goBack();
  await expect(page).not.toHaveURL(/report-project-register\.page=2/);
  await expect(
    table.locator('tbody tr:visible').first().locator('td').first().locator('p').first(),
  ).toHaveText(firstPageFirstCode);

  const stickyPosition = await table
    .locator('thead th')
    .first()
    .evaluate((element) => getComputedStyle(element).position);
  expect(stickyPosition).toBe('sticky');

  await reportSearch.fill('PRJ-2027-001');
  await expect(page).toHaveURL(/report-project-register\.q=PRJ-2027-001/);
  await expect(table.locator('tbody tr:visible')).toHaveCount(1);
  await expect(table.locator('tbody tr:visible')).toContainText('PRJ-2027-001');
  await expect(table.locator('tfoot')).toContainText('Whole report total — all rows');

  // An active search that still spans two pages prints every matching row,
  // while filtered-out rows stay hidden; screen page 2 shows only its tail.
  await reportSearch.fill('PRJ-2027');
  await expect(page).toHaveURL(/report-project-register\.q=PRJ-2027/);
  await expect(pager).toContainText('Showing 1–25 of 26');
  await pager.getByRole('button', { name: '2', exact: true }).click();
  await expect(page).toHaveURL(/report-project-register\.page=2/);
  await expect(table.locator('tbody tr:visible')).toHaveCount(1);
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('group', { name: 'Table filters' })).toBeHidden();
  await expect(table.locator('tbody tr:visible')).toHaveCount(26);
  await expect(table.locator('tbody tr', { hasText: 'PC-SETTLE-PRJ-1' })).toBeHidden();
  const printHeader = await table
    .locator('thead th')
    .first()
    .evaluate((element) => getComputedStyle(element).position);
  expect(printHeader).toBe('static');
  const printHeadingDisplay = await table
    .locator('thead')
    .evaluate((element) => getComputedStyle(element).display);
  expect(printHeadingDisplay).toBe('table-header-group');
  const printTotalsDisplay = await table
    .locator('tfoot')
    .evaluate((element) => getComputedStyle(element).display);
  expect(printTotalsDisplay).toBe('table-row-group');
  await page.emulateMedia({ media: 'screen' });

  // ---- Audit trail: true server-side paging, immediate filtering and export
  // link carrying the active filter.
  await page.goto('/admin/audit');
  const auditFilters = page.getByRole('group', { name: 'Table filters' });
  await expect(auditFilters).toBeVisible();
  await expect(page.locator('tbody tr').first()).toBeVisible();
  await expect(page.getByRole('group', { name: 'Pagination' })).toBeVisible();
  const normalize = (value: string) => value.replace(/\s+/g, ' ').trim();
  const firstAuditRow = normalize(await page.locator('tbody tr').first().innerText());
  await expect(
    page.getByRole('group', { name: 'Pagination' }).getByRole('button', { name: 'Prev' }),
  ).toBeDisabled();
  await page.getByRole('group', { name: 'Pagination' }).getByRole('button', { name: 'Next' }).click();
  await expect(page).toHaveURL(/audit\.page=2/);
  await expect
    .poll(async () => normalize(await page.locator('tbody tr').first().innerText()))
    .not.toBe(firstAuditRow);
  await page.goBack();
  await expect(page).not.toHaveURL(/audit\.page=2/);
  await expect
    .poll(async () => normalize(await page.locator('tbody tr').first().innerText()))
    .toBe(firstAuditRow);

  await auditFilters.getByLabel('Entity type').selectOption('user');
  await expect(page).toHaveURL(/audit\.entityType=user/);
  await expect(page.getByRole('link', { name: 'Export CSV' })).toHaveAttribute(
    'href',
    /entityType=user/,
  );

  await auditFilters.getByLabel('Search').fill('zzz-no-such-entry-174');
  await expect(page).toHaveURL(/audit\.q=zzz-no-such-entry-174/);
  await expect(page.getByText('No audit entries match the filter.')).toBeVisible();
  await auditFilters.getByRole('button', { name: 'Clear' }).click();
  await expect(page).not.toHaveURL(/audit\.q=/);
  await expect(page.getByText('No audit entries match the filter.')).toHaveCount(0);
  await expect(page.locator('tbody tr').first()).toBeVisible();
});

test.describe('unauthenticated boundaries', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('redirects an unauthenticated dashboard visit to sign-in @t3', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  });

  test('serves a healthy JSON payload from /healthz @t3', async ({ page }) => {
    const response = await page.request.get(`${baseURL()}/healthz`);
    expect(response.status()).toBe(200);
    expect(response.headers()['cache-control']).toBe('no-store');
    const payload = (await response.json()) as {
      status?: string;
      database?: string;
      latencyMs?: number;
    };
    expect(payload).toMatchObject({ status: 'ok', database: 'ok' });
    expect(typeof payload.latencyMs).toBe('number');
  });
});

// #103 (https://github.com/tahopetis/strapla/issues/103): a dynamic segment that
// is not a UUID used to reach Postgres, which threw (22P02), so the error
// boundary rendered instead of the styled 404. Every dynamic record route now
// validates its ids at the boundary with `isRecordId` and takes the not-found
// path before any query.
//
// The HTTP status is deliberately not asserted: `app/loading.tsx` streams the
// signed-in shell while `requireUser()` runs, so Next.js has committed to 200
// before a page-level `notFound()` can fire (the documented "soft 404", see
// https://github.com/vercel/next.js/discussions/76501). The contract this test
// proves is the app's own page: the styled 404, never the error boundary.
test('renders the styled 404 for a malformed record id (#103) @t3', async ({ page }) => {
  const malformedRoutes = [
    '/plan/annual/close',
    '/plan/annual/not-a-uuid/close',
    '/plan/annual/not-a-uuid/recurring-ops/not-a-uuid',
    '/plan/programs/not-a-uuid',
    '/plan/projects/not-a-uuid',
    '/plan/projects/not-a-uuid/allocations/not-a-uuid',
  ];
  for (const route of malformedRoutes) {
    await page.goto(route);
    await expect(page.getByRole('heading', { name: 'Page not found' }), route).toBeVisible();
  }

  // A well-formed id for a record that does not exist is indistinguishable from
  // a malformed one: the same styled 404 rather than a database error.
  await page.goto('/plan/projects/00000000-0000-0000-0000-000000000000');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
});
