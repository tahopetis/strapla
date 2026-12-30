import { expect, test, type Page } from '@playwright/test';
import { withSql } from './support/db';
import { openRowDialog, rowByText, rowCell } from './support/dialogs';
import { rp } from './support/money';
import { openAnnualPlanTab } from './support/plan-views';

/**
 * The closed-year correction surface for the three record types the other
 * specs only open the affordance for (#108, ADR-0007 §2).
 *
 * `corrections.spec.ts` saves a program budget, an allocation and the project
 * metadata. An ijin prinsip record, a recurring ops item and a commitment entry
 * are also correctable after the close, and until this spec their save paths
 * were unit-tested only — the affordance was pinned, the write was not. The
 * issue tracker recorded that as a release-blocking gap.
 *
 * This spec runs **after** every spec that asserts on foundation figures (the
 * `zz-` prefix keeps it last in the t2 project) because it changes closed-year
 * money that earlier assertions read: the corrected ijin approved amount, the
 * recurring ops budget and the open commitment of the post-close settlement
 * fixture all move. The later tiers do not read them: t3 is a read-only sweep
 * and t4 owns FY2028–FY2031, not FY2027.
 */

const CLOSED_YEAR = 2027;
const CLOSED_PLAN_HEADING = `FY${CLOSED_YEAR} annual plan`;

const PROJECT = { code: 'PRJ-2027-001', name: 'Device Refresh 2027' } as const;
const PROJECT_LABEL = `${PROJECT.code} · ${PROJECT.name}`;
const IJIN_APPROVED_FOUNDATION = 800_000_000;
const IJIN_APPROVED_CORRECTED = 810_000_000;

const RECURRING_ITEM = 'Leased lines 2027';
const RECURRING_OPEX_FOUNDATION = 240_000_000;
const RECURRING_OPEX_CORRECTED = 250_000_000;

const SETTLEMENT_PROJECT = 'Post-close settlement project';
const COMMITMENT_REFERENCE = 'POST-CLOSE-PO-27';
const COMMITMENT_AMOUNT_FOUNDATION = 30_000_000;
const COMMITMENT_AMOUNT_CORRECTED = 25_000_000;

const IJIN_REASON = 'Correct the directors-approved amount after close.';
const RECURRING_REASON = 'Correct the closed-year leased-lines budget.';
const COMMITMENT_REASON = 'Correct the closed-year purchase order amount.';

const CORRECTION_BANNER =
  'This fiscal year is closed. Saving is recorded as a correction after close, and the close snapshot does not change.';
const CORRECTED_AFTER_CLOSE = 'Corrected after close';

/** The `<section>` a Card renders, found by its heading, so page copy cannot match. */
const cardByHeading = (page: Page, name: string) =>
  page.locator('section').filter({ has: page.getByRole('heading', { name, exact: true }) });

const openClosedAnnualPlan = async (page: Page): Promise<void> => {
  await page.goto('/plan/annual');
  await page
    .locator('tbody tr', { hasText: `FY${CLOSED_YEAR}` })
    .getByRole('link', { name: 'Open' })
    .click();
  await expect(page.getByRole('heading', { name: CLOSED_PLAN_HEADING })).toBeVisible();
};

/** Reveals the closed-year form behind the affordance and checks the frame. */
const openCorrection = async (card: ReturnType<typeof cardByHeading>): Promise<void> => {
  await expect(card.getByText(CORRECTED_AFTER_CLOSE, { exact: true })).toHaveCount(0);
  await expect(card.locator('form')).toHaveCount(0);
  await card.getByRole('button', { name: 'Correct record' }).click();
  await expect(card.getByText(CORRECTION_BANNER)).toBeVisible();
};

test('corrects an ijin prinsip record, a recurring ops item and a commitment after close @t2', async ({
  page,
}) => {
  test.setTimeout(180_000);

  // ------------------------------------------------------- ijin prinsip record
  await page.goto('/plan/projects');
  await page
    .locator('tbody tr', { hasText: PROJECT.name })
    .getByRole('link', { name: 'Open' })
    .click();
  await expect(page.getByRole('heading', { name: PROJECT_LABEL })).toBeVisible();

  const ijinCard = cardByHeading(page, 'Ijin prinsip');
  await expect(ijinCard).toContainText(rp(IJIN_APPROVED_FOUNDATION));
  await openCorrection(ijinCard);
  await ijinCard.locator('input[name="approvedAmount"]').fill(String(IJIN_APPROVED_CORRECTED));
  await ijinCard.locator('textarea[name="reason"]').fill(IJIN_REASON);
  await ijinCard.getByRole('button', { name: 'Update ijin prinsip' }).click();
  await expect(page.getByText(`Ijin prinsip for ${PROJECT.code} saved.`)).toBeVisible();
  await expect(ijinCard.getByText(rp(IJIN_APPROVED_CORRECTED))).toBeVisible();
  await expect(ijinCard.getByText(CORRECTED_AFTER_CLOSE, { exact: true })).toBeVisible();
  // The closed page keeps its read-only frame: the form is gone again.
  await expect(ijinCard.locator('form')).toHaveCount(0);

  // ---------------------------------------------------- recurring ops item
  await openClosedAnnualPlan(page);
  await openAnnualPlanTab(page, 'recurring-ops');
  const recurringRow = rowByText(page, `RO-2027-001 · ${RECURRING_ITEM}`);
  await expect(recurringRow).toBeVisible();
  await expect(rowCell(recurringRow, 3)).toHaveText(rp(RECURRING_OPEX_FOUNDATION));
  await expect(recurringRow.getByRole('button', { name: 'Void item' })).toHaveCount(0);
  await expect(recurringRow.locator('form')).toHaveCount(0);
  const recurringDialog = await openRowDialog(
    page,
    recurringRow,
    'Correct record',
    'Correct recurring ops item',
  );
  await expect(recurringDialog.getByText(CORRECTION_BANNER)).toBeVisible();
  const recurringForm = recurringDialog.locator('form');
  // The item's budget is its ceiling; the correction edits the same field set
  // the open-year form uses, and the reason is required.
  await expect(recurringForm.locator('textarea[name="reason"]')).toBeVisible();
  await recurringForm.locator('input[name="opexBudget"]').fill(String(RECURRING_OPEX_CORRECTED));
  await recurringForm.locator('textarea[name="reason"]').fill(RECURRING_REASON);
  await recurringForm.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText(`Recurring ops item “${RECURRING_ITEM}” updated.`)).toBeVisible();
  const correctedRecurringRow = rowByText(page, `RO-2027-001 · ${RECURRING_ITEM}`);
  await expect(rowCell(correctedRecurringRow, 3)).toHaveText(rp(RECURRING_OPEX_CORRECTED));
  await expect(correctedRecurringRow.getByText(CORRECTED_AFTER_CLOSE, { exact: true })).toBeVisible();
  await expect(page.locator('main form')).toHaveCount(0);

  // ----------------------------------------------------------- commitment
  // The post-close settlement fixture: its FY2027 allocation carries one open
  // commitment, and the closed year corrects its amount in place.
  const allocation = await withSql(async (sql) => {
    const rows = await sql<{ allocation_id: string; project_id: string }[]>`
      select a.id as allocation_id, p.id as project_id
      from project_year_allocations a
      join projects p on p.id = a.project_id
      join annual_plans ap on ap.id = a.annual_plan_id
      where p.name = ${SETTLEMENT_PROJECT} and ap.fiscal_year = ${CLOSED_YEAR}
      limit 1
    `;
    const row = rows[0];
    if (!row) throw new Error(`The ${SETTLEMENT_PROJECT} FY${CLOSED_YEAR} allocation is missing.`);
    return row;
  });

  await page.goto(`/plan/projects/${allocation.project_id}/allocations/${allocation.allocation_id}`);
  const commitmentRow = page.locator('tbody tr', { hasText: COMMITMENT_REFERENCE });
  await expect(commitmentRow).toHaveCount(1);
  await expect(commitmentRow).toContainText(rp(COMMITMENT_AMOUNT_FOUNDATION));
  await commitmentRow.getByRole('button', { name: 'Correct record' }).click();
  await expect(commitmentRow.getByText(CORRECTION_BANNER)).toBeVisible();
  await commitmentRow.locator('input[name="amount"]').fill(String(COMMITMENT_AMOUNT_CORRECTED));
  await commitmentRow.locator('textarea[name="reason"]').fill(COMMITMENT_REASON);
  await commitmentRow.getByRole('button', { name: 'Save commitment' }).click();
  await expect(
    page.getByText(`Commitment ${COMMITMENT_REFERENCE} updated.`),
  ).toBeVisible();
  await expect(commitmentRow).toContainText(rp(COMMITMENT_AMOUNT_CORRECTED));
  await expect(commitmentRow.getByText(CORRECTED_AFTER_CLOSE, { exact: true })).toBeVisible();
});

test('audits the three correction types as corrections, never as updates @t2', async ({ page }) => {
  // The audit action is the contract: a closed-year save is recorded as
  // `correction`, and the reason travels with it (ADR-0007 §5). Read the
  // append-only table directly — the record pages are only a view of it.
  const rows = await withSql(async (sql) => {
    const entries = await sql<
      { entity_type: string; action: string; reason: string | null }[]
    >`
      select entity_type, action, reason
      from audit_entries
      where reason in (${IJIN_REASON}, ${RECURRING_REASON}, ${COMMITMENT_REASON})
      order by created_at
    `;
    const updates = await sql<{ count: number }[]>`
      select count(*)::int as count
      from audit_entries
      where action = 'update'
        and entity_type in ('ijin_prinsip', 'recurring_ops_item', 'commitment_entry')
        and reason in (${IJIN_REASON}, ${RECURRING_REASON}, ${COMMITMENT_REASON})
    `;
    return { entries, updates: updates[0]?.count ?? 0 };
  });

  expect(rows.entries).toHaveLength(3);
  expect(rows.entries.map((entry) => entry.entity_type).sort()).toEqual([
    'commitment_entry',
    'ijin_prinsip',
    'recurring_ops_item',
  ]);
  expect(rows.entries.every((entry) => entry.action === 'correction')).toBe(true);
  expect(rows.updates).toBe(0);

  // The records still render their markers for a reader arriving fresh.
  await page.goto('/plan/annual');
  await page
    .locator('tbody tr', { hasText: `FY${CLOSED_YEAR}` })
    .getByRole('link', { name: 'Open' })
    .click();
  await openAnnualPlanTab(page, 'recurring-ops');
  await expect(
    rowByText(page, `RO-2027-001 · ${RECURRING_ITEM}`).getByText(CORRECTED_AFTER_CLOSE, {
      exact: true,
    }),
  ).toBeVisible();
});
