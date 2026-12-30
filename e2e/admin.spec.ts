import { expect, test, type Locator, type Page } from '@playwright/test';
import { ADMIN, createMember, signInWithSessionCookie } from './support/auth';
import { withSql } from './support/db';
import { openDialog, openRowDialog, rowByText, rowCell } from './support/dialogs';
import { openAnnualPlanTab } from './support/plan-views';

/**
 * Member lifecycle and the audit trail (@t2). The members screen is exercised
 * through its real forms: create, deactivate, activate, reset password and
 * revoke sessions, with a second signed-out browser context proving the new
 * password works and that a minted session stops working after revocation.
 * The audit test then filters for the deactivation it just made, opens the
 * before/after disclosure and checks the CSV export carries the same reason.
 *
 * Protections: the members screen never renders a deactivate control on your own
 * row ("this is you"). The server also refuses "You cannot deactivate your own
 * account." and "The last active account cannot be deactivated." (see
 * src/server/admin/actions.ts); neither refusal is reachable from the rendered
 * UI because your own row has no form and you always stay active when
 * deactivating someone else, so the UI-level protection is asserted here and the
 * last-active rule is asserted where the hub states it.
 */
const MEMBER = {
  name: 'Lifecycle Admin',
  email: 'lifecycle-admin@strapla.test',
  initialPassword: 'lifecycle password one',
  newPassword: 'lifecycle password two',
};

const AUDIT_TARGET = {
  name: 'Audit Target',
  email: 'audit-target@strapla.test',
  password: 'audit target password',
};

function baseURL(): string {
  return test.info().project.use.baseURL ?? 'http://127.0.0.1:3000';
}

/** Reloads the members screen and opens the row's Manage disclosure. */
async function openManager(page: Page, email: string): Promise<Locator> {
  await page.goto('/admin/members');
  const row = page.locator('tbody tr', { hasText: email });
  await row.locator('summary', { hasText: 'Manage' }).click();
  await expect(row.locator('details').first()).toHaveJSProperty('open', true);
  return row;
}

test('manages a member through create, deactivate, activate, password reset and session revoke @t2', async ({
  browser,
  page,
}) => {
  await page.goto('/admin/members');
  await expect(page.getByRole('heading', { name: 'Members', exact: true })).toBeVisible();

  const createForm = page
    .locator('form')
    .filter({ has: page.getByRole('button', { name: 'Create member' }) });
  await createForm.locator('input[name="name"]').fill(MEMBER.name);
  await createForm.locator('input[name="email"]').fill(MEMBER.email);
  await createForm.locator('input[name="password"]').fill(MEMBER.initialPassword);
  await page.getByRole('button', { name: 'Create member' }).click();
  await expect(page.getByRole('status')).toContainText(`Member ${MEMBER.name} created.`);

  let row = await openManager(page, MEMBER.email);
  await expect(row.getByText('active', { exact: true })).toBeVisible();
  // Every Manage form submits the same member id; read one to mint a session.
  const memberUserId = await row.locator('input[name="userId"]').first().inputValue();
  expect(memberUserId).toBeTruthy();

  await row.getByRole('button', { name: 'Deactivate member' }).click();
  const deactivateDialog = row.getByRole('dialog');
  await expect(deactivateDialog).toBeVisible();
  await deactivateDialog
    .locator('textarea[name="reason"]')
    .fill('Lifecycle test: deactivation.');
  await deactivateDialog.getByRole('button', { name: 'Deactivate member' }).click();
  await expect(page.getByRole('status')).toContainText(`Member ${MEMBER.name} deactivated.`);
  await expect(
    page.locator('tbody tr', { hasText: MEMBER.email }).getByText('deactivated', { exact: true }),
  ).toBeVisible();

  row = await openManager(page, MEMBER.email);
  const activateForm = row
    .locator('form')
    .filter({ has: page.getByRole('button', { name: 'Activate member' }) });
  await activateForm.locator('textarea[name="reason"]').fill('Lifecycle test: reactivation.');
  await activateForm.getByRole('button', { name: 'Activate member' }).click();
  await expect(page.getByRole('status')).toContainText(`Member ${MEMBER.name} activated.`);
  await expect(
    page.locator('tbody tr', { hasText: MEMBER.email }).getByText('active', { exact: true }),
  ).toBeVisible();

  row = await openManager(page, MEMBER.email);
  const resetForm = row
    .locator('form')
    .filter({ has: page.getByRole('button', { name: 'Reset password' }) });
  await resetForm.locator('input[name="password"]').fill(MEMBER.newPassword);
  await resetForm.locator('textarea[name="reason"]').fill('Lifecycle test: password reset.');
  await resetForm.getByRole('button', { name: 'Reset password' }).click();
  await expect(page.getByRole('status')).toContainText(`Password reset for ${MEMBER.email}.`);

  // The new password signs in from a signed-out context.
  const memberContext = await browser.newContext({
    baseURL: baseURL(),
    storageState: { cookies: [], origins: [] },
  });
  const memberPage = await memberContext.newPage();
  await memberPage.goto('/login', { waitUntil: 'domcontentloaded' });
  await expect(memberPage).toHaveURL(/\/login$/);
  await expect(memberPage.locator('input[name="email"]')).toBeVisible({ timeout: 15_000 });
  await memberPage.locator('input[name="email"]').fill(MEMBER.email);
  await memberPage.locator('input[name="password"]').fill(MEMBER.newPassword);
  await memberPage.getByRole('button', { name: 'Sign in' }).click();
  await expect(memberPage).toHaveURL(/\/dashboard$/);
  await expect(memberPage.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();

  // A minted session for the same member works until the sessions are revoked.
  await signInWithSessionCookie(memberContext, baseURL(), memberUserId);
  await memberPage.goto('/dashboard');
  await expect(memberPage.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();

  row = await openManager(page, MEMBER.email);
  const revokeForm = row
    .locator('form')
    .filter({ has: page.getByRole('button', { name: 'Revoke sessions' }) });
  await revokeForm.locator('textarea[name="reason"]').fill('Lifecycle test: session revoke.');
  await revokeForm.getByRole('button', { name: 'Revoke sessions' }).click();
  await expect(page.getByRole('status')).toContainText(`Sessions revoked for ${MEMBER.email}.`);

  await memberPage.goto('/dashboard');
  await expect(memberPage).toHaveURL(/\/login\?reason=ended/);
  await expect(memberPage.getByRole('status')).toContainText('Your session ended. Sign in again to continue.');
  await memberContext.close();
});

test('protects the signed-in administrator from deactivation @t2', async ({ page }) => {
  await page.goto('/admin/members');
  const ownRow = page.locator('tbody tr', { hasText: ADMIN.email });

  await expect(ownRow.getByText('this is you')).toBeVisible();
  await expect(ownRow.getByText('active', { exact: true })).toBeVisible();
  // The deactivate control is not rendered for your own account.
  await expect(ownRow.getByRole('button', { name: 'Deactivate member' })).toHaveCount(0);

  await page.goto('/admin');
  await expect(page.getByText('The last active account cannot be deactivated.')).toBeVisible();
});

test('filters the audit trail and exports the reason of a just-made change @t2', async ({ page }) => {
  const target = await createMember({
    name: AUDIT_TARGET.name,
    email: AUDIT_TARGET.email,
    password: AUDIT_TARGET.password,
  });
  const reason = 'Audit trail probe: deactivation reason.';

  await page.goto('/admin/members');
  const targetRow = page.locator('tbody tr', { hasText: target.email });
  await targetRow.locator('summary', { hasText: 'Manage' }).click();
  await targetRow.getByRole('button', { name: 'Deactivate member' }).click();
  const targetDialog = targetRow.getByRole('dialog');
  await targetDialog.locator('textarea[name="reason"]').fill(reason);
  await targetDialog.getByRole('button', { name: 'Deactivate member' }).click();
  await expect(page.getByRole('status')).toContainText(`Member ${target.name} deactivated.`);

  // q searches actor, entity, action and reason.
  await page.goto('/admin/audit');
  await page.locator('input[name="q"]').fill('Audit trail probe');
  await page.getByRole('button', { name: 'Filter' }).click();
  await expect(page).toHaveURL(/[?&]q=Audit/);
  await expect(page.locator('tbody tr', { hasText: reason })).toBeVisible();

  // entityType narrows to user entries; custom-field entries disappear.
  await page.goto('/admin/audit');
  await page.locator('select[name="entityType"]').selectOption('user');
  await page.getByRole('button', { name: 'Filter' }).click();
  await expect(page).toHaveURL(/entityType=user/);
  await expect(page.locator('tbody tr', { hasText: reason })).toBeVisible();
  await expect(page.locator('tbody').getByText('Custom field', { exact: true })).toHaveCount(0);

  // action narrows to the deactivation token.
  await page.goto('/admin/audit');
  await page.locator('select[name="action"]').selectOption('member_deactivate');
  await page.getByRole('button', { name: 'Filter' }).click();
  await expect(page).toHaveURL(/action=member_deactivate/);
  await expect(page.locator('tbody tr', { hasText: reason })).toBeVisible();
  await expect(page.locator('tbody').getByText('member_create', { exact: true })).toHaveCount(0);

  // actor narrows by the administrator who made the change.
  await page.goto('/admin/audit');
  await page
    .locator('select[name="actor"]')
    .selectOption({ label: 'Portfolio Owner (e2e-owner@strapla.test)' });
  await page.getByRole('button', { name: 'Filter' }).click();
  await expect(page).toHaveURL(/actor=/);
  await expect(page.locator('tbody tr', { hasText: reason })).toBeVisible();

  // Before/after disclosure keeps the snapshot of the member that changed.
  await page.goto('/admin/audit?action=member_deactivate');
  const deactivationRow = page.locator('tbody tr', { hasText: reason });
  await deactivationRow.getByText('Show values').click();
  await expect(deactivationRow.getByText('Before', { exact: true })).toBeVisible();
  await expect(deactivationRow.getByText('After', { exact: true })).toBeVisible();
  await expect(deactivationRow.locator('pre', { hasText: '"isActive": true' })).toBeVisible();
  await expect(deactivationRow.locator('pre', { hasText: '"isActive": false' })).toBeVisible();

  // The CSV export applies the same filters and carries the just-made reason.
  const origin = new URL(page.url()).origin;
  const response = await page.request.get(`${origin}/admin/audit/export?action=member_deactivate`);
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toContain('text/csv');
  const csv = await response.text();
  expect(csv).toContain(reason);
  expect(csv).toContain(AUDIT_TARGET.email);
});

/**
 * The administrator-managed spend-category list (charter §4, BR-22; issue #107).
 *
 * One journey through the whole list: create one category, refuse the same name
 * while it is active (case-insensitively), rename it with a reason and check the
 * audit snapshot straight in the database, create a second category, pin the
 * reorder edge controls, move one above the other, prove the stored order in the
 * recurring-ops picker, use the category from a recurring-ops item, deactivate
 * it (the picker drops it while the existing item keeps its name), refuse the
 * retired name, and reactivate it.
 *
 * The foundation leaves FY2028 as the open annual plan, so its recurring-ops
 * create form is the active-only picker this journey reads. Every name here is
 * E2E-only, so the seeded categories other specs rely on are untouched.
 */
test('administers the spend-category list through create, rename, reorder, deactivate and reactivate @t2', async ({
  page,
}) => {
  // The journey crosses the admin list and the FY2028 plan several times, with a
  // full-page redirect after every mutation; the default 120 s cap is tight when
  // a dev server recompiles a route on the way.
  test.setTimeout(180_000);

  const TRAVEL_AND_MEALS = 'E2E Travel & Meals';
  const TRAVEL = 'E2E Travel';
  const MEALS = 'E2E Meals';
  const RENAME_REASON = 'E2E: the picker only needs the shorter name.';
  const DEACTIVATE_REASON = 'E2E: retiring Travel while a record still names it.';
  const REACTIVATE_REASON = 'E2E: Travel is needed again.';

  const categoryRows = page.locator('ul[aria-label="Spend categories"] > li');
  const addCategoryForm = page
    .locator('form')
    .filter({ has: page.getByRole('button', { name: 'Add category' }) });

  // ------------------------------------------------------------- hub entry
  // The list is reached from the Administration hub card, not the main navigation
  // (src/app/(app)/admin/page.tsx).
  await page.goto('/admin');
  await expect(page.getByRole('heading', { name: 'Administration', exact: true })).toBeVisible();
  const hubCard = page.locator('section').filter({ hasText: 'Spend categories' });
  await expect(hubCard.getByRole('link', { name: 'Manage spend categories' })).toBeVisible();
  await hubCard.getByRole('link', { name: 'Manage spend categories' }).click();
  await expect(page).toHaveURL(/\/admin\/spend-categories$/);
  await expect(page.getByRole('heading', { name: 'Spend categories', exact: true })).toBeVisible();

  // ---------------------------------------------------------------- create
  // A new category starts active, references nothing and shows the "Not used
  // yet" usage line (src/server/admin/spend-category-actions.ts).
  await addCategoryForm.locator('input[name="name"]').fill(TRAVEL_AND_MEALS);
  await addCategoryForm.getByRole('button', { name: 'Add category' }).click();
  await expect(page.getByRole('status')).toContainText(
    `Spend category “${TRAVEL_AND_MEALS}” added.`,
  );
  const travelAndMealsRow = categoryRows.filter({ hasText: TRAVEL_AND_MEALS });
  await expect(travelAndMealsRow).toHaveCount(1);
  await expect(travelAndMealsRow.getByText('active', { exact: true })).toBeVisible();
  await expect(travelAndMealsRow.getByText('Not used yet', { exact: true })).toBeVisible();

  // ------------------------------------------ duplicate name, case-insensitive
  // Names are unique regardless of case and status (src/domain/spend-categories.ts),
  // so a lower-case submission is still the same name: it is refused inline in
  // the form's alert, not by the database, and nothing is written.
  const rowCountBeforeDuplicate = await categoryRows.count();
  await addCategoryForm.locator('input[name="name"]').fill(TRAVEL_AND_MEALS.toLowerCase());
  await addCategoryForm.getByRole('button', { name: 'Add category' }).click();
  await expect(addCategoryForm.getByRole('alert')).toContainText(
    `A spend category named “${TRAVEL_AND_MEALS.toLowerCase()}” already exists.`,
  );
  await expect(categoryRows).toHaveCount(rowCountBeforeDuplicate);

  // ---------------------------------------------------------------- rename
  // The row's Rename disclosure requires a reason and records the before/after
  // name in the audit trail in the same transaction as the update.
  const renameDetails = travelAndMealsRow.locator('details');
  await travelAndMealsRow.locator('summary', { hasText: 'Rename' }).click();
  await expect(renameDetails).toHaveJSProperty('open', true);
  await renameDetails.locator('input[name="name"]').fill(TRAVEL);
  await renameDetails.locator('textarea[name="reason"]').fill(RENAME_REASON);
  await renameDetails.getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByRole('status')).toContainText(`Spend category “${TRAVEL}” renamed.`);
  const travelRow = categoryRows.filter({ hasText: TRAVEL });
  await expect(travelRow).toHaveCount(1);
  await expect(travelRow.getByText(TRAVEL, { exact: true })).toBeVisible();

  // The newest update audit row is this rename: reason plus both name snapshots.
  const auditRows = await withSql(async (sql) => {
    const rows = await sql<
      { reason: string | null; before_name: string | null; after_name: string | null }[]
    >`
      select reason, before->>'name' as before_name, after->>'name' as after_name
      from audit_entries
      where action = 'spend_category_update' and entity_type = 'spend_category'
      order by created_at desc
      limit 1
    `;
    return rows;
  });
  const latestRename = auditRows[0];
  expect(latestRename).toBeDefined();
  expect(latestRename?.reason).toBe(RENAME_REASON);
  expect(latestRename?.before_name).toBe(TRAVEL_AND_MEALS);
  expect(latestRename?.after_name).toBe(TRAVEL);

  // ----------------------------------------- order: append, edges, move up
  await addCategoryForm.locator('input[name="name"]').fill(MEALS);
  await addCategoryForm.getByRole('button', { name: 'Add category' }).click();
  await expect(page.getByRole('status')).toContainText(`Spend category “${MEALS}” added.`);
  // A new category appends to the end of the list.
  await expect(categoryRows.last()).toContainText(MEALS);

  // The first and last rows have no neighbour to swap with, so their control is
  // disabled in the render: no request is made and no "already at the top" flash
  // exists on an ordinary page load.
  await expect(categoryRows.first().getByRole('button', { name: 'Move up' })).toBeDisabled();
  await expect(categoryRows.last().getByRole('button', { name: 'Move down' })).toBeDisabled();

  // Both additions appended, so the last two rows are ours; moving Meals up
  // swaps it with Travel and the flash names the row that moved.
  await categoryRows
    .filter({ hasText: MEALS })
    .getByRole('button', { name: 'Move up' })
    .click();
  await expect(page.getByRole('status')).toContainText(`“${MEALS}” moved up.`);
  await expect(categoryRows.nth(-2)).toContainText(MEALS);
  await expect(categoryRows.nth(-1)).toContainText(TRAVEL);

  // The order is stored in sort_order, not just rendered once: a reload keeps it.
  await page.reload();
  await expect(categoryRows.nth(-2)).toContainText(MEALS);
  await expect(categoryRows.nth(-1)).toContainText(TRAVEL);

  // --------------------------------- the active-only picker follows the order
  // FY2028 is the open year the foundation leaves active, so its recurring-ops
  // add form is the same active, sort_order-ordered picker the spend form
  // uses (src/server/plan/annual-queries.ts).
  const openRecurringDialog = async (): Promise<Locator> =>
    openDialog(
      page,
      page.getByRole('button', { name: 'Add recurring ops item', exact: true }),
      'Add recurring ops item',
    );
  // An <option> in a closed <select> is hidden to Playwright, so compare its text.
  const categoryOptionLabels = async (form: Locator): Promise<string[]> =>
    form.locator('select[name="categoryId"] option').allTextContents();

  await page.goto('/plan/annual');
  await page.locator('tbody tr', { hasText: 'FY2028' }).getByRole('link', { name: 'Open' }).click();
  await expect(page.getByRole('heading', { name: 'FY2028 annual plan', exact: true })).toBeVisible();
  await openAnnualPlanTab(page, 'recurring-ops');
  let recurringDialog = await openRecurringDialog();
  let recurringForm = recurringDialog.locator('form');
  const pickerOrder = await categoryOptionLabels(recurringForm);
  expect(pickerOrder.indexOf(MEALS)).toBeGreaterThanOrEqual(0);
  expect(pickerOrder.indexOf(TRAVEL)).toBeGreaterThan(pickerOrder.indexOf(MEALS));

  // A record that references the category is what the usage line counts below.
  const suggestedCode = await recurringForm.locator('input[name="code"]').inputValue();
  expect(suggestedCode).toMatch(/^RO-2028-\d{3}$/);
  await recurringForm.locator('input[name="name"]').fill('E2E category item');
  await recurringForm.locator('select[name="categoryId"]').selectOption({ label: TRAVEL });
  await recurringForm.locator('input[name="opexBudget"]').fill('1000000');
  await recurringForm.getByRole('button', { name: 'Add recurring ops item' }).click();
  await expect(page.getByRole('status')).toContainText(
    'Recurring ops item “E2E category item” created.',
  );
  await expect(rowByText(page, `${suggestedCode} · E2E category item`)).toBeVisible();

  // --------------------------------- usage, deactivation, hidden from the picker
  await page.goto('/admin/spend-categories');
  // The usage line counts the live records that reference the category.
  const usedTravelRow = categoryRows.filter({ hasText: TRAVEL });
  await expect(usedTravelRow.getByText('1 recurring ops item', { exact: true })).toBeVisible();

  await usedTravelRow.getByRole('button', { name: 'Deactivate category' }).click();
  const deactivateDialog = usedTravelRow.getByRole('dialog');
  await expect(deactivateDialog).toBeVisible();
  await expect(
    deactivateDialog.getByRole('heading', { name: `Deactivate “${TRAVEL}”?` }),
  ).toBeVisible();
  await deactivateDialog.locator('textarea[name="reason"]').fill(DEACTIVATE_REASON);
  await deactivateDialog.getByRole('button', { name: 'Deactivate category' }).click();
  await expect(page.getByRole('status')).toContainText(`Spend category “${TRAVEL}” deactivated.`);
  const retiredTravelRow = categoryRows.filter({ hasText: TRAVEL });
  await expect(retiredTravelRow.getByText('inactive', { exact: true })).toBeVisible();

  // The picker lists active categories only, so the retired row disappears...
  await page.goto('/plan/annual');
  await page.locator('tbody tr', { hasText: 'FY2028' }).getByRole('link', { name: 'Open' }).click();
  // The plan page is a client-side navigation: wait for it before reading the
  // options, or the read runs against the register page and sees none.
  await expect(page.getByRole('heading', { name: 'FY2028 annual plan', exact: true })).toBeVisible();
  await openAnnualPlanTab(page, 'recurring-ops');
  recurringDialog = await openRecurringDialog();
  recurringForm = recurringDialog.locator('form');
  await expect(recurringForm.locator('select[name="categoryId"]')).toBeVisible();
  const pickerAfterRetire = await categoryOptionLabels(recurringForm);
  expect(pickerAfterRetire.indexOf(TRAVEL)).toBe(-1);
  expect(pickerAfterRetire.indexOf(MEALS)).toBeGreaterThanOrEqual(0);
  await recurringDialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(recurringDialog).toBeHidden();
  // ...while the existing item keeps displaying the stored name: deactivation is
  // the retirement path precisely so historical records stay readable (BR-24).
  let recurringItemRow = rowByText(page, `${suggestedCode} · E2E category item`);
  await expect(rowCell(recurringItemRow, 1)).toHaveText(TRAVEL);

  // A routine edit after the retirement must keep the stored category: the edit
  // form offers the retired row as an "(inactive)" option (and the update allows
  // keeping it) instead of silently dropping the classification (#107 review).
  const editItemDialog = await openRowDialog(page, recurringItemRow, 'Edit item');
  const editItemForm = editItemDialog.locator('form');
  const editCategoryOptions = await editItemForm
    .locator('select[name="categoryId"] option')
    .allTextContents();
  expect(editCategoryOptions).toContain(`${TRAVEL} (inactive)`);
  await editItemForm.locator('textarea[name="reason"]').fill(DEACTIVATE_REASON);
  await editItemForm.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('status')).toContainText(
    'Recurring ops item “E2E category item” updated.',
  );
  recurringItemRow = rowByText(page, `${suggestedCode} · E2E category item`);
  await expect(rowCell(recurringItemRow, 1)).toHaveText(TRAVEL);

  // -------------------------------------- the retired name, then reactivation
  await page.goto('/admin/spend-categories');
  // Deactivation does not free the name: a second row would make the retired one
  // indistinguishable, so the refusal points at reactivation instead.
  await addCategoryForm.locator('input[name="name"]').fill(TRAVEL);
  await addCategoryForm.getByRole('button', { name: 'Add category' }).click();
  await expect(addCategoryForm.getByRole('alert')).toContainText(
    `An inactive spend category already uses the name “${TRAVEL}”. Reactivate it instead.`,
  );

  const inactiveTravelRow = categoryRows.filter({ hasText: TRAVEL });
  await inactiveTravelRow.getByRole('button', { name: 'Reactivate category' }).click();
  const reactivateDialog = inactiveTravelRow.getByRole('dialog');
  await expect(reactivateDialog).toBeVisible();
  await expect(
    reactivateDialog.getByRole('heading', { name: `Reactivate “${TRAVEL}”?` }),
  ).toBeVisible();
  await reactivateDialog.locator('textarea[name="reason"]').fill(REACTIVATE_REASON);
  await reactivateDialog.getByRole('button', { name: 'Reactivate category' }).click();
  await expect(page.getByRole('status')).toContainText(`Spend category “${TRAVEL}” reactivated.`);
  const reactivatedTravelRow = categoryRows.filter({ hasText: TRAVEL });
  await expect(reactivatedTravelRow.getByText('active', { exact: true })).toBeVisible();

  // Reactivation restores the stored position, so the picker offers the category
  // again where the reorder above left it (Meals still before Travel).
  await page.goto('/plan/annual');
  await page.locator('tbody tr', { hasText: 'FY2028' }).getByRole('link', { name: 'Open' }).click();
  await expect(page.getByRole('heading', { name: 'FY2028 annual plan', exact: true })).toBeVisible();
  await openAnnualPlanTab(page, 'recurring-ops');
  recurringDialog = await openRecurringDialog();
  recurringForm = recurringDialog.locator('form');
  await expect(recurringForm.locator('select[name="categoryId"]')).toBeVisible();
  const pickerAfterReactivate = await categoryOptionLabels(recurringForm);
  const reactivatedTravelPosition = pickerAfterReactivate.indexOf(TRAVEL);
  const reactivatedMealsPosition = pickerAfterReactivate.indexOf(MEALS);
  expect(reactivatedTravelPosition).toBeGreaterThanOrEqual(0);
  expect(reactivatedMealsPosition).toBeGreaterThanOrEqual(0);
  expect(reactivatedMealsPosition).toBeLessThan(reactivatedTravelPosition);
});
