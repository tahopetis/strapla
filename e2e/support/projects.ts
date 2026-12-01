import { expect, type Page } from '@playwright/test';
import { openDialog } from './dialogs';

/**
 * One `createProject` helper for every spec that needs a project. The create
 * form lives in the shared modal, so the form is not in the DOM until the
 * "New project" trigger is pressed; a spec that reached for the form directly
 * would sit on a closed dialog and time out.
 */
export interface CreateProjectInput {
  /** The originating-program option, exactly as the select labels it. */
  programLabel: string;
  name: string;
  /** Omit to let the server generate the next code for the start year. */
  code?: string;
  owner?: string;
  startFiscalYear: number | string;
  endFiscalYear: number | string;
  fullLife: number | string;
  submittedPrice?: number | string;
  finalDealPrice?: number | string;
}

export async function createProject(page: Page, input: CreateProjectInput): Promise<void> {
  await page.goto('/plan/projects');
  const dialog = await openDialog(
    page,
    page.getByRole('button', { name: 'New project', exact: true }),
    'Create project',
  );
  const form = dialog.locator('form');
  await form
    .locator('select[name="originatingProgramId"]')
    .selectOption({ label: input.programLabel });
  if (input.code) await form.locator('input[name="code"]').fill(input.code);
  await form.locator('input[name="name"]').fill(input.name);
  if (input.owner) await form.locator('input[name="owner"]').fill(input.owner);
  await form.locator('input[name="startFiscalYear"]').fill(String(input.startFiscalYear));
  await form.locator('input[name="endFiscalYear"]').fill(String(input.endFiscalYear));
  await form
    .locator('input[name="allocatedBudgetFullLife"]')
    .fill(String(input.fullLife));
  if (input.submittedPrice !== undefined) {
    await form.locator('input[name="submittedPrice"]').fill(String(input.submittedPrice));
  }
  if (input.finalDealPrice !== undefined) {
    await form.locator('input[name="finalDealPrice"]').fill(String(input.finalDealPrice));
  }
  await form.getByRole('button', { name: 'Create project' }).click();
  await expect(
    page.getByText(
      input.code ? `Project ${input.code} created.` : /Project PRJ-\d{4}-\d+ created\./,
    ),
  ).toBeVisible();
}
