import { expect, type Locator, type Page } from '@playwright/test';
import type { AnnualPlanTab } from '../../src/lib/annual-plan-tabs';

export type { AnnualPlanTab };

/**
 * The activation strip attached below a plan register. The plan status badge
 * and the other header actions stay in the page header; the reason field and
 * the activate button live here, next to the records the activation freezes.
 */
export function planActivation(page: Page): Locator {
  return page.getByRole('group', { name: 'Plan activation' });
}

/** The annual plan detail page's URL-driven view tabs (#173). */
export function annualPlanTabs(page: Page): Locator {
  return page.getByRole('navigation', { name: 'Annual plan views' });
}

const TAB_LABELS: Record<AnnualPlanTab, RegExp> = {
  overview: /^Overview$/,
  programs: /^Programs \(\d+\)$/,
  'recurring-ops': /^Recurring operations \(\d+\)$/,
};

/** Opens one annual plan tab by its link and waits for it to become current. */
export async function openAnnualPlanTab(page: Page, tab: AnnualPlanTab): Promise<void> {
  const link = annualPlanTabs(page).getByRole('link', { name: TAB_LABELS[tab] });
  await expect(link).toBeVisible();
  await link.click();
  await expect(link).toHaveAttribute('aria-current', 'page');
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
