import { expect, type Locator, type Page } from '@playwright/test';

/**
 * The activation strip attached below a plan register. The plan status badge
 * and the other header actions stay in the page header; the reason field and
 * the activate button live here, next to the records the activation freezes.
 */
export function planActivation(page: Page): Locator {
  return page.getByRole('group', { name: 'Plan activation' });
}

/** Fills the activation reason and submits the strip's button. */
export async function activatePlan(
  page: Page,
  buttonLabel: string,
  reason: string,
): Promise<void> {
  const group = planActivation(page);
  await expect(group).toBeVisible();
  const form = group.locator('form');
  await form.locator('textarea[name="reason"]').fill(reason);
  await form.getByRole('button', { name: buttonLabel }).click();
}
