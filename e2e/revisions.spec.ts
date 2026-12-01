import { expect, test, type Locator, type Page } from '@playwright/test';
import { openDialog, openRowDialog, rowByText } from './support/dialogs';
import { rp } from './support/money';
import { activatePlan } from './support/plan-views';
import { createProject } from './support/projects';

/**
 * Budget revisions and the plan-data import (tier T2, #112 / ADR-0006 §4 and
 * #110).
 *
 * The spec owns its fiscal year: the plan-data import journey below creates the
 * FY2030 draft and fills it through the generated CSV templates; the revision
 * journey then activates that year. It never depends on the year the close spec
 * leaves active and never closes a year another spec needs. The import test runs
 * first (file order) and leaves FY2030 a draft; the revision journey opens that
 * same year and also creates it itself when it is missing (`--grep`).
 *
 * The plan-data import covers the #110 cycle end to end: the three data sets in
 * dependency order, the generated CSV/XLSX templates with the active custom-field
 * columns, an invalid file that writes nothing and reports its bad rows by
 * physical line, each valid load (programs with a continuation link, a project
 * with its ijin prinsip and custom-field value, and the project year allocation),
 * the occupied-year re-run guard and the not-a-draft surface guard.
 *
 * The revision coverage is the acceptance path end to end:
 *
 * 1. posting a revision on an active year, with the formal decision missing, so
 *    the register shows *awaiting decision reference* and recording the decision
 *    attaches it;
 * 2. the activation freeze: budgets are not editable, a program created during
 *    the active year starts at zero and is funded by the revision;
 * 3. refusals: an unbalanced switch, and a switch above the donor program's
 *    unallocated budget.
 *
 * The de-allocation floor (an allocation below open commitments plus spend) and
 * the cross-component shift rule need a project, an allocation and a commitment
 * to set up; they are covered by the domain and action unit tests instead.
 */

const REVISION_YEAR = 2030;
const FLOOR_PROJECT = { code: 'REV-2030-PRJ', name: 'Revision floor project' };
const PROGRAMS = {
  donor: { code: 'PRG-2030-01', name: 'Network renewal' },
  receiver: { code: 'PRG-2030-02', name: 'Device refresh' },
};
const SI_LABEL = 'SI-01 · Digital Workplace';

/**
 * The records the plan-data import fixtures create (e2e/fixtures/plan-import).
 * The fixture files are static CSV, so their codes and the fiscal year are
 * literals there: keep them in sync with REVISION_YEAR if the year ever moves.
 */
const IMPORT_REFERENCE = 'E2E-IMP-2030';
const IMPORTED_PROGRAM = { code: 'PRG-2030-IMP-01', name: 'Imported network program' };
const IMPORTED_SECOND_PROGRAM = { code: 'PRG-2030-IMP-02', name: 'Imported device program' };
const IMPORTED_PROJECT = { code: 'PRJ-2030-IMP-01', name: 'Imported campus network' };
const IMPORT_CONTINUATION_LABEL = 'Continues program PRG-2027-001 · Workplace Modernisation 2027';

const openAnnualPlan = async (page: Page, year: number): Promise<void> => {
  await page.goto('/plan/annual');
  await page.locator('tbody tr', { hasText: `FY${year}` }).getByRole('link', { name: 'Open' }).click();
  await expect(page.getByRole('heading', { name: `FY${year} annual plan` })).toBeVisible();
};

/**
 * Opens an annual plan, creating it from the register first when it is missing.
 * The plan-data import test creates the FY2030 draft when both journeys run in
 * file order; this keeps the revision journey runnable on its own (for example
 * with --grep) and after a partial run. Returns the plan's URL.
 */
const ensureAnnualPlan = async (page: Page, year: number): Promise<string> => {
  await page.goto('/plan/annual');
  if ((await page.locator('tbody tr', { hasText: `FY${year}` }).count()) === 0) {
    const dialog = await openDialog(
      page,
      page.getByRole('button', { name: 'New annual plan', exact: true }),
      'New annual plan',
    );
    const form = dialog.locator('form');
    await form.locator('select[name="fiscalYear"]').selectOption(String(year));
    await form.getByRole('button', { name: 'Create annual plan' }).click();
    await expect(page.getByText(`Annual plan FY${year} created.`)).toBeVisible();
  }
  await page.locator('tbody tr', { hasText: `FY${year}` }).getByRole('link', { name: 'Open' }).click();
  await expect(page.getByRole('heading', { name: `FY${year} annual plan` })).toBeVisible();
  return page.url();
};

const activateAnnualPlan = async (page: Page, year: number): Promise<void> => {
  const headerActions = page.getByRole('group', { name: 'Page header actions' });
  await expect(headerActions.getByText('draft', { exact: true })).toBeVisible();
  // The activation form is the strip below the program register, not the header.
  await activatePlan(page, 'Activate annual plan', `FY${year} budget approved.`);
  await expect(page.getByText(`Annual plan FY${year} activated.`)).toBeVisible();
  await expect(headerActions.getByText('active', { exact: true })).toBeVisible();
};

/** The "Add program" dialog's form: the trigger opens it and it is not in the DOM before. */
const openProgramDialog = async (page: Page): Promise<Locator> =>
  openDialog(
    page,
    page.getByRole('button', { name: 'Add program', exact: true }),
    'Add program',
  );

const fillProgramDialog = async (
  form: Locator,
  program: { code: string; name: string },
): Promise<void> => {
  await form.locator('input[name="code"]').fill(program.code);
  await form.locator('input[name="name"]').fill(program.name);
  await form.locator('select[name="siId"]').selectOption({ label: SI_LABEL });
};

const createProgram = async (
  page: Page,
  program: { code: string; name: string },
): Promise<void> => {
  const dialog = await openProgramDialog(page);
  const form = dialog.locator('form');
  await fillProgramDialog(form, program);
  await form.getByRole('button', { name: 'Add program' }).click();
  await expect(page.getByText(`Annual program ${program.code} created.`)).toBeVisible();
};

const openRevisionRegister = async (page: Page): Promise<void> => {
  await page.getByRole('link', { name: 'Open the revision register' }).click();
  await expect(
    page.getByRole('heading', { name: `FY${REVISION_YEAR} budget revisions` }),
  ).toBeVisible();
};

/** The create form's line grid is one signed cell per program and component. */
const deltaField = (page: Page, program: { code: string; name: string }, component: 'capex' | 'opex') =>
  page.getByLabel(`${program.code} · ${program.name} ${component} delta`);

const postRevision = async (
  page: Page,
  input: {
    reason: string;
    decisionReference?: string;
    lines: Array<{ program: { code: string; name: string }; capex?: string; opex?: string }>;
  },
): Promise<void> => {
  const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Post revision' }) });
  await form.locator('textarea[name="reason"]').fill(input.reason);
  await form.locator('input[name="decisionReference"]').fill(input.decisionReference ?? '');
  for (const line of input.lines) {
    if (line.capex !== undefined) await deltaField(page, line.program, 'capex').fill(line.capex);
    if (line.opex !== undefined) await deltaField(page, line.program, 'opex').fill(line.opex);
  }
  await form.getByRole('button', { name: 'Post revision' }).click();
};

/**
 * A 20M FY2030 allocation under the donor program, so the switch floor can be
 * separated from the negative-budget guard: after the 40M switch the donor
 * still has budget but no longer enough unallocated to cover a 50M switch.
 */
const createFloorAllocation = async (page: Page): Promise<void> => {
  await createProject(page, {
    programLabel: `${PROGRAMS.donor.code} · ${PROGRAMS.donor.name} (FY${REVISION_YEAR}, SI-01)`,
    code: FLOOR_PROJECT.code,
    name: FLOOR_PROJECT.name,
    startFiscalYear: REVISION_YEAR,
    endFiscalYear: REVISION_YEAR,
    fullLife: 20_000_000,
  });

  await rowByText(page, FLOOR_PROJECT.name).getByRole('link', { name: 'Open' }).click();
  const allocationForm = page
    .locator('form')
    .filter({ has: page.getByRole('button', { name: 'Add allocation' }) });
  await allocationForm
    .locator('select[name="annualProgramId"]')
    .selectOption({
      label: `FY${REVISION_YEAR} · ${PROGRAMS.donor.code} · ${PROGRAMS.donor.name}`,
    });
  await allocationForm.locator('input[name="allocationCapex"]').fill('20000000');
  await allocationForm.locator('input[name="allocationOpex"]').fill('0');
  await allocationForm.getByRole('button', { name: 'Add allocation' }).click();
  await expect(
    page.getByText(`Project year allocation FY${REVISION_YEAR} created.`),
  ).toBeVisible();
};

test('imports a draft fiscal year\'s plan data through the three templates @t2', async ({
  page,
}) => {
  // Four template/upload/load cycles plus detours to the annual-plan, project and
  // guard pages; the default 120 s cap is tight when a dev server recompiles a
  // route on the way.
  test.setTimeout(240_000);

  // ------------------------------------------- the draft year and its surface
  const annualPlanUrl = await ensureAnnualPlan(page, REVISION_YEAR);
  const headerActions = page.getByRole('group', { name: 'Page header actions' });
  await expect(headerActions.getByText('draft', { exact: true })).toBeVisible();
  // The recurring plan import is offered only while this annual plan is a draft
  // (#110): the surface replaces the opening-balance cut-over, which is final.
  await expect(headerActions.getByRole('link', { name: 'Import plan data' })).toBeVisible();
  await headerActions.getByRole('link', { name: 'Import plan data' }).click();
  await expect(page.getByRole('heading', { name: 'Import plan data', exact: true })).toBeVisible();

  const importForm = page
    .locator('form')
    .filter({ has: page.getByRole('button', { name: 'Validate file' }) });
  const dataSetsCard = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Data sets', exact: true }) });
  const dataSetRow = (title: string) => dataSetsCard.locator('li').filter({ hasText: title });

  // ------------------------------------------ the three data sets in order
  // A draft year whose previous year is still open accepts all three; each data
  // set is filled by its own template, upload and load, in dependency order.
  await expect(dataSetsCard.locator('li')).toHaveCount(3);
  await expect(dataSetsCard.locator('li').nth(0)).toContainText('Annual programs');
  await expect(dataSetsCard.locator('li').nth(1)).toContainText('Projects');
  await expect(dataSetsCard.locator('li').nth(2)).toContainText('Project year allocations');
  await expect(dataSetsCard.getByText('available', { exact: true })).toHaveCount(3);

  // ------------------------------------------------- templates (CSV/XLSX)
  const csvTemplateLink = importForm.getByRole('link', { name: 'CSV template' });
  const xlsxTemplateLink = importForm.getByRole('link', { name: 'XLSX template' });
  const csvHref = await csvTemplateLink.getAttribute('href');
  const xlsxHref = await xlsxTemplateLink.getAttribute('href');
  if (!csvHref || !xlsxHref) {
    throw new Error('The import wizard did not render both template links.');
  }

  const csvResponse = await page.request.get(new URL(csvHref, page.url()).toString());
  expect(csvResponse.status()).toBe(200);
  expect(csvResponse.headers()['content-type']).toContain('text/csv');
  const programsTemplate = await csvResponse.text();
  // The generated template is the fixture contract: the declared money headers
  // and the load-reason convention every created record's audit entry carries.
  expect(programsTemplate).toContain('Capex budget (Rp)');
  expect(programsTemplate).toContain(`Plan data — FY${REVISION_YEAR} import / <reference>`);

  const xlsxResponse = await page.request.get(new URL(xlsxHref, page.url()).toString());
  expect(xlsxResponse.status()).toBe(200);
  expect(xlsxResponse.headers()['content-type']).toContain('spreadsheetml');

  // The projects template appends the active custom-field columns from the
  // registry, so the seeded Procurement method is importable as a column
  // (Administration → Custom fields is the runtime source of truth).
  await importForm.locator('select[name="dataSet"]').selectOption('projects');
  await expect(csvTemplateLink).toHaveAttribute('href', /dataSet=projects/);
  const projectsCsvHref = await csvTemplateLink.getAttribute('href');
  if (!projectsCsvHref) throw new Error('The projects CSV template link has no href.');
  const projectsTemplateResponse = await page.request.get(
    new URL(projectsCsvHref, page.url()).toString(),
  );
  expect(projectsTemplateResponse.status()).toBe(200);
  expect(await projectsTemplateResponse.text()).toContain('Procurement method');

  // -------------------------------- an invalid file writes nothing (#110)
  // The header, the code and the amounts are valid; the strategic initiative
  // code does not exist. The whole file is refused by physical line and the year
  // stays empty.
  await importForm.locator('select[name="dataSet"]').selectOption('annual-programs');
  await importForm.locator('input[name="reference"]').fill(IMPORT_REFERENCE);
  await importForm
    .locator('input[name="file"]')
    .setInputFiles('e2e/fixtures/plan-import/programs-invalid.csv');
  await importForm.getByRole('button', { name: 'Validate file' }).click();
  const invalidPrograms = importForm.getByRole('alert');
  await expect(invalidPrograms).toContainText(/problem\(s\); nothing was written/);
  await expect(invalidPrograms).toContainText('line 2 · ');
  await expect(invalidPrograms).toContainText(
    'Strategic initiative SI-99 does not exist in this plan.',
  );
  // A reload re-reads the occupancy guards from the database: the data set is
  // still "available", which proves the refused validation wrote nothing.
  await page.reload();
  await expect(dataSetRow('Annual programs').getByText('available', { exact: true })).toBeVisible();

  // ---------------------------------------- the programs data set loads once
  await importForm.locator('select[name="dataSet"]').selectOption('annual-programs');
  await importForm.locator('input[name="reference"]').fill(IMPORT_REFERENCE);
  await importForm
    .locator('input[name="file"]')
    .setInputFiles('e2e/fixtures/plan-import/programs.csv');
  await importForm.getByRole('button', { name: 'Validate and load' }).click();
  await expect(page.getByRole('status')).toContainText(
    `Imported 2 annual programs for FY${REVISION_YEAR}.`,
  );

  // The two programs are on the year they were loaded into; the first one also
  // carries the continuation link its template column named, validated against
  // the earlier-year program of the same initiative.
  await page.goto(annualPlanUrl);
  await expect(
    page.getByRole('heading', { name: `${IMPORTED_PROGRAM.code} · ${IMPORTED_PROGRAM.name}` }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', {
      name: `${IMPORTED_SECOND_PROGRAM.code} · ${IMPORTED_SECOND_PROGRAM.name}`,
    }),
  ).toBeVisible();
  await expect(page.getByText(IMPORT_CONTINUATION_LABEL)).toBeVisible();

  // Back on the import surface the programs data set is spent: the card says so
  // and the server guard blocks a second load.
  await headerActions.getByRole('link', { name: 'Import plan data' }).click();
  await expect(page.getByRole('heading', { name: 'Import plan data', exact: true })).toBeVisible();
  await expect(dataSetRow('Annual programs')).toContainText('already loaded');

  // The occupied-year guard mirrors the server rule: the year already holds two
  // programs and the programs set loads only once, so both controls are
  // disabled before a file is even chosen.
  await importForm.locator('select[name="dataSet"]').selectOption('annual-programs');
  await expect(importForm.getByRole('alert')).toContainText(
    `FY${REVISION_YEAR} already has 2 annual programs. The annual-programs load runs once, before the year has programs.`,
  );
  await expect(importForm.getByRole('button', { name: 'Validate file' })).toBeDisabled();
  await expect(importForm.getByRole('button', { name: 'Validate and load' })).toBeDisabled();

  // ------------------------------------------- the projects data set (1 row)
  await importForm.locator('select[name="dataSet"]').selectOption('projects');
  await importForm.locator('input[name="reference"]').fill(IMPORT_REFERENCE);
  await importForm
    .locator('input[name="file"]')
    .setInputFiles('e2e/fixtures/plan-import/projects.csv');
  await importForm.getByRole('button', { name: 'Validate and load' }).click();
  await expect(page.getByRole('status')).toContainText(
    `Imported 1 project for FY${REVISION_YEAR}.`,
  );

  // The project is created with its ijin prinsip record and its custom-field
  // value: both are visible on the project page afterwards.
  await page.goto('/plan/projects');
  await page
    .locator('tbody tr', { hasText: IMPORTED_PROJECT.code })
    .getByRole('link', { name: 'Open' })
    .click();
  await expect(
    page.getByRole('heading', {
      name: `${IMPORTED_PROJECT.code} · ${IMPORTED_PROJECT.name}`,
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator('dd', { hasText: 'Tender' })).toBeVisible();
  const ijinCard = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Ijin prinsip', exact: true }) });
  await expect(ijinCard.getByText('002/IP/2030')).toBeVisible();

  // ------------------------------ the allocations data set and its refusals
  await page.goto(`${annualPlanUrl}/import`);
  await expect(page.getByRole('heading', { name: 'Import plan data', exact: true })).toBeVisible();
  // PRJ-2027-001 exists in the plan but its life is FY2027 only, so it is not
  // active in the target year: the whole file is refused by line.
  await importForm.locator('select[name="dataSet"]').selectOption('project-year-allocations');
  await importForm.locator('input[name="reference"]').fill(IMPORT_REFERENCE);
  await importForm
    .locator('input[name="file"]')
    .setInputFiles('e2e/fixtures/plan-import/allocations-invalid.csv');
  await importForm.getByRole('button', { name: 'Validate file' }).click();
  const invalidAllocations = importForm.getByRole('alert');
  await expect(invalidAllocations).toContainText(/problem\(s\); nothing was written/);
  await expect(invalidAllocations).toContainText('line 2 · ');
  await expect(invalidAllocations).toContainText(`not active in FY${REVISION_YEAR}`);
  // Reload: the allocations set is still empty, so the refusal wrote nothing.
  await page.reload();
  await expect(
    dataSetRow('Project year allocations').getByText('available', { exact: true }),
  ).toBeVisible();

  // ----------------------------------------- the allocations load succeeds
  await importForm.locator('select[name="dataSet"]').selectOption('project-year-allocations');
  await importForm.locator('input[name="reference"]').fill(IMPORT_REFERENCE);
  await importForm
    .locator('input[name="file"]')
    .setInputFiles('e2e/fixtures/plan-import/allocations.csv');
  await importForm.getByRole('button', { name: 'Validate and load' }).click();
  await expect(page.getByRole('status')).toContainText(
    `Imported 1 project year allocation for FY${REVISION_YEAR}.`,
  );

  // The allocation ties the new project to the imported program in its year.
  await page.goto('/plan/projects');
  await page
    .locator('tbody tr', { hasText: IMPORTED_PROJECT.code })
    .getByRole('link', { name: 'Open' })
    .click();
  await expect(
    page.getByRole('heading', {
      name: `FY${REVISION_YEAR} · ${IMPORTED_PROGRAM.code} · ${IMPORTED_PROGRAM.name}`,
      exact: true,
    }),
  ).toBeVisible();

  // -------------------------------- the surface guard on an active year
  // FY2028 is active, so the same route explains why it cannot receive a load
  // instead of rendering the wizard (the guard the server action enforces, in
  // src/domain/plan-import.ts).
  await page.goto('/plan/annual');
  const activeYearHref = await page
    .locator('tbody tr', { hasText: 'FY2028' })
    .getByRole('link', { name: 'Open' })
    .getAttribute('href');
  if (!activeYearHref) throw new Error('The FY2028 annual plan link has no href.');
  await page.goto(`${activeYearHref}/import`);
  await expect(page.getByRole('heading', { name: 'Import plan data', exact: true })).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'The import is not available', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText('Plan data can only be imported into a draft annual plan.', { exact: true }),
  ).toBeVisible();
  // The wizard is not rendered at all on a blocked year.
  await expect(page.locator('select[name="dataSet"]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Validate and load' })).toHaveCount(0);

  // ------------------------------------------------- leave the year a draft
  // The revision test below continues from here: FY2030 stays a draft, so that
  // test activates it itself after creating its own programs.
  await page.goto(annualPlanUrl);
  await expect(headerActions.getByText('draft', { exact: true })).toBeVisible();
  await expect(headerActions.getByRole('link', { name: 'Import plan data' })).toBeVisible();
});

test('posts a revision with the decision awaited, then records it, and freezes the budget form @t2', async ({
  page,
}) => {
  // ------------------------------------------------- a revision-enabled year
  // The import test above creates the FY2030 draft when both run in file order;
  // this helper creates the year only when it is missing, so this journey also
  // runs on its own (for example with --grep).
  await ensureAnnualPlan(page, REVISION_YEAR);
  await activateAnnualPlan(page, REVISION_YEAR);

  // A program created while the year is active starts at zero: the budget
  // fields are gone and the form says how it is funded. The form only exists
  // once its trigger opens the dialog.
  const programDialog = await openProgramDialog(page);
  const programForm = programDialog.locator('form');
  await expect(
    programForm.getByText(/A program created while the plan is active starts with a zero budget/),
  ).toBeVisible();
  await expect(
    programForm.locator('input[name="capexBudget"]:not([type="hidden"])'),
  ).toHaveCount(0);
  await fillProgramDialog(programForm, PROGRAMS.donor);
  await programForm.getByRole('button', { name: 'Add program' }).click();
  await expect(page.getByText(`Annual program ${PROGRAMS.donor.code} created.`)).toBeVisible();
  await createProgram(page, PROGRAMS.receiver);

  // ---------------------------------------------------- post the revision
  await openRevisionRegister(page);
  await expect(page.getByText(`No budget revisions posted for FY${REVISION_YEAR} yet.`)).toBeVisible();

  await postRevision(page, {
    reason: 'Annual efficiency cut reversed for network renewal',
    lines: [{ program: PROGRAMS.donor, capex: '100000000' }],
  });
  await expect(page.getByText('Budget revision REV-2030-001 posted.')).toBeVisible();

  // The register names the number, the reason and the missing decision.
  await expect(page.locator('li').filter({ hasText: 'REV-2030-001' })).toHaveCount(1);
  await expect(page.getByText('awaiting decision reference')).toBeVisible();
  await expect(page.getByText(rp(100_000_000)).first()).toBeVisible();

  // Each line links to its program (#115): the register is navigable.
  const revisionCard = page.locator('li').filter({ hasText: 'REV-2030-001' });
  await expect(revisionCard.getByRole('columnheader', { name: 'Line', exact: true })).toBeVisible();
  await expect(revisionCard.getByRole('cell', { name: 'capex', exact: true })).toBeVisible();
  const lineLink = revisionCard.getByRole('link', { name: /PRG-2030-01 · Network renewal/ });
  await expect(lineLink).toBeVisible();
  await expect(lineLink).toHaveAttribute('href', /^\/plan\/programs\/[0-9a-f-]+$/);

  // ------------------------------------- the freeze and the effective budget
  await openAnnualPlan(page, REVISION_YEAR);
  // The plan header carries the revision count and the awaiting-decision state.
  const planHeader = page.getByRole('group', { name: 'Page header actions' });
  await expect(planHeader.getByText('1 revision', { exact: true })).toBeVisible();
  await expect(planHeader.getByText('1 awaiting decision', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open the revision register' })).toBeVisible();
  const donorRow = rowByText(page, `${PROGRAMS.donor.code} · ${PROGRAMS.donor.name}`);
  await expect(donorRow).toContainText(`capex ${rp(100_000_000)}`);
  await expect(donorRow).toContainText(`revisions ${rp(100_000_000)}`);
  // the edit form keeps the non-amount fields but has no budget inputs
  const editProgramDialog = await openRowDialog(page, donorRow, 'Edit program');
  const editProgramForm = editProgramDialog.locator('form');
  await expect(
    editProgramForm.getByText(/Budgets are frozen while the plan is active/),
  ).toBeVisible();
  await expect(
    editProgramForm.locator('input[name="capexBudget"]:not([type="hidden"])'),
  ).toHaveCount(0);
  await expect(editProgramForm.locator('input[name="name"]')).toHaveValue(PROGRAMS.donor.name);
  await editProgramDialog.getByRole('button', { name: 'Cancel' }).click();

  // ------------------------------------------ record the formal decision
  await openRevisionRegister(page);
  const awaitingRevision = page.locator('li').filter({ hasText: 'REV-2030-001' });
  await awaitingRevision.getByText('Record the decision reference').click();
  await awaitingRevision.locator('input[name="decisionReference"]').fill('SC-2030-01');
  await awaitingRevision
    .locator('textarea[name="reason"]')
    .fill('Steering committee decision recorded.');
  await awaitingRevision.getByRole('button', { name: 'Record decision' }).click();
  await expect(page.getByText('Decision reference recorded for REV-2030-001.')).toBeVisible();
  await expect(page.getByText('awaiting decision reference')).toHaveCount(0);
  await expect(page.getByText('SC-2030-01')).toBeVisible();
});

test('posts a balanced switch and refuses an unbalanced one and one above the floor @t2', async ({
  page,
}) => {
  // FY2030 is active with PRG-2030-01 holding Rp 100.000.000 of unallocated
  // capex and PRG-2030-02 at zero (the previous test posted it). Add a 20M
  // allocation so the switch floor has something to run out of.
  await createFloorAllocation(page);
  await openAnnualPlan(page, REVISION_YEAR);
  await openRevisionRegister(page);

  // ------------------------------------------------------- the balance rule
  await postRevision(page, {
    reason: 'Unbalanced candidate',
    lines: [
      { program: PROGRAMS.donor, capex: '-40000000' },
      { program: PROGRAMS.receiver, capex: '25000000' },
    ],
  });
  await expect(page.getByText(/Capex lines do not balance/).first()).toBeVisible();
  await expect(page.locator('li').filter({ hasText: 'REV-2030-002' })).toHaveCount(0);

  // ---------------------------------------------------- a balanced switch
  await postRevision(page, {
    reason: 'Move network budget to device refresh',
    decisionReference: 'SC-2030-02',
    lines: [
      { program: PROGRAMS.donor, capex: '-40000000' },
      { program: PROGRAMS.receiver, capex: '40000000' },
    ],
  });
  await expect(page.getByText('Budget revision REV-2030-002 posted.')).toBeVisible();
  await expect(page.locator('li').filter({ hasText: 'REV-2030-002' })).toHaveCount(1);

  // The register keeps both revisions; the second carries its decision.
  await expect(page.locator('li').filter({ hasText: 'REV-2030-' })).toHaveCount(2);
  await expect(page.getByText('SC-2030-02')).toBeVisible();
  // A switch is two lines in one document: donor down, receiver up, both linked.
  const switchCard = page.locator('li').filter({ hasText: 'REV-2030-002' });
  await expect(switchCard.getByRole('link', { name: /PRG-2030-01 · Network renewal/ })).toBeVisible();
  await expect(switchCard.getByRole('link', { name: /PRG-2030-02 · Device refresh/ })).toBeVisible();

  // ------------------------------------------ more than is unallocated
  // A 20M allocation sits under the donor program. After the 40M switch the
  // donor has 60M budget and 40M unallocated; a 50M switch stays above zero but
  // cannot be covered, so the floor refuses it and it never reaches the register.
  await postRevision(page, {
    reason: 'Switch above the unallocated budget',
    lines: [
      { program: PROGRAMS.donor, capex: '-50000000' },
      { program: PROGRAMS.receiver, capex: '50000000' },
    ],
  });
  await expect(page.getByText(/this switch takes/)).toBeVisible();
  await expect(page.locator('li').filter({ hasText: 'REV-2030-003' })).toHaveCount(0);
  await expect(page.locator('li').filter({ hasText: 'REV-2030-' })).toHaveCount(2);
});
