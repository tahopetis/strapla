import { expect, type Locator, type Page } from '@playwright/test';

/**
 * A converted add/edit form lives in the shared `Modal`: the form is not in the
 * DOM until its trigger is pressed, so a spec opens the dialog first and then
 * fills the form inside it. The dialog's accessible name is the modal title
 * (`Modal` `title`), which usually equals the trigger label.
 */
export async function openDialog(page: Page, trigger: Locator, title: string): Promise<Locator> {
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: title, exact: true });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Opens the dialog of one register row: the row's trigger, then its title. */
export async function openRowDialog(
  page: Page,
  row: Locator,
  triggerLabel: string,
  title: string = triggerLabel,
): Promise<Locator> {
  return openDialog(page, row.getByRole('button', { name: triggerLabel, exact: true }), title);
}

/** A register row by its primary cell text, e.g. `PRG-2028-001 · Network renewal`. */
export function rowByText(page: Page, text: string | RegExp): Locator {
  return page.locator('tbody tr').filter({ hasText: text });
}

/** Fills the page's table search box so a row beyond the current page is shown. */
export async function searchTable(page: Page, text: string): Promise<void> {
  const search = page.getByRole('group', { name: 'Table filters' }).getByLabel('Search').first();
  await expect(search).toBeVisible();
  await search.fill(text);
}

/** One cell of a register row, 0-based (the primary cell is 0). */
export function rowCell(row: Locator, column: number): Locator {
  return row.getByRole('cell').nth(column);
}
