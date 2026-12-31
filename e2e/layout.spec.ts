import { expect, test, type Locator, type Page } from '@playwright/test';
import { openDialog } from './support/dialogs';

/**
 * Desktop geometry (@layout): the assertions the rest of the suite cannot make.
 *
 * Two failures prompted this file. Every native `<dialog>` opened in the
 * top-left corner, because a dialog is centred by the UA rule `margin: auto`
 * and Tailwind's preflight resets the margin on `*` — see the `dialog:modal`
 * rule in `src/app/globals.css`. And a page could scroll horizontally, or a
 * table could clip a header inside its card, without a single spec noticing:
 * until now every test asked whether text was visible, never where it was.
 *
 * The project depends on `foundation` on purpose. On an empty database every
 * money cell is `Rp 0`, the tables fit in a shoebox, and a layout guard would
 * pass over the very bug it exists to catch.
 */

/** The widths that matter: the supported floor, a common laptop, a large display. */
const DESKTOP_VIEWPORTS = [
  { width: 1366, height: 768 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
] as const;

/** Tailwind `px-4` on both shell containers in `src/app/(app)/layout.tsx`. */
const SHELL_GUTTER_PX = 16;

/** Tailwind `max-w-4xl` on the Help guide wrapper in `src/app/(app)/help/page.tsx`. */
const HELP_MEASURE_PX = 56 * 16;

/**
 * The densest routes: a KPI dashboard, a summary page, a register table and a
 * detail page. Between them they carry every grid, table and card pattern the
 * shell has to survive.
 */
const DENSE_ROUTES = [
  '/dashboard',
  '/plan',
  '/plan/projects',
  '/plan/strategic',
  '/reports/division',
];

/** Asserts a dialog's centre matches the viewport's centre on both axes. */
async function expectCentred(page: Page, dialog: Locator): Promise<void> {
  const box = await dialog.boundingBox();
  expect(box, 'the dialog has no bounding box').not.toBeNull();
  const viewport = page.viewportSize();
  expect(viewport, 'the viewport size is unknown').not.toBeNull();

  const centreX = box!.x + box!.width / 2;
  const centreY = box!.y + box!.height / 2;
  expect(
    Math.abs(centreX - viewport!.width / 2),
    `the dialog is ${Math.round(centreX)}px from the left, not centred at ${viewport!.width / 2}px`,
  ).toBeLessThanOrEqual(2);
  expect(
    Math.abs(centreY - viewport!.height / 2),
    `the dialog is ${Math.round(centreY)}px down, not centred at ${viewport!.height / 2}px`,
  ).toBeLessThanOrEqual(2);
}

for (const { width, height } of DESKTOP_VIEWPORTS) {
  test.describe(`at ${width}x${height}`, () => {
    test.use({ viewport: { width, height } });

    test(`centres the form dialog at ${width}x${height}`, async ({ page }) => {
      await page.goto('/plan/projects');
      const dialog = await openDialog(
        page,
        page.getByRole('button', { name: 'New project', exact: true }),
        'Create project',
      );
      await expectCentred(page, dialog);

      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    });

    test(`centres the confirmation dialog at ${width}x${height}`, async ({ page }) => {
      await page.goto('/plan/strategic');
      // Scoped to the card that carries it: the open dialog holds a submit
      // button with the same label, and only this one is the trigger.
      const dialog = await openDialog(
        page,
        page
          .locator('section')
          .filter({ has: page.getByRole('heading', { name: 'Plan details', exact: true }) })
          .getByRole('button', { name: 'Archive plan' }),
        'Archive the strategic plan?',
      );
      await expectCentred(page, dialog);

      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    });

    // Fields in a row share one label track and one control track, so a label
    // wrapping to a second line cannot push its input below its neighbours.
    test(`aligns the inputs in each Add initiative row at ${width}x${height}`, async ({ page }) => {
      await page.goto('/plan/strategic');
      const dialog = await openDialog(
        page,
        page.getByRole('button', { name: 'Add initiative', exact: true }),
        'Add initiative',
      );
      const form = dialog.locator('form');

      const rows = [
        ['code', 'name', 'owner'],
        ['envelopeCapex', 'envelopeOpex', 'priorCapex'],
        ['priorOpex', 'notes'],
      ];
      for (const names of rows) {
        const tops: number[] = [];
        for (const name of names) {
          const box = await form.locator(`[name="${name}"]`).boundingBox();
          expect(box, `${name} has no bounding box`).not.toBeNull();
          tops.push(box!.y);
        }
        expect(
          Math.max(...tops) - Math.min(...tops),
          `${names.join(', ')} inputs are not aligned: ${tops.map((top) => Math.round(top)).join(', ')}`,
        ).toBeLessThanOrEqual(2);
      }

      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    });

    test(`does not scroll the page sideways at ${width}x${height}`, async ({ page }) => {
      for (const route of DENSE_ROUTES) {
        await page.goto(route);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow, `${route} overflows the viewport horizontally`).toBeLessThanOrEqual(0);
      }
    });

    test(`fills the viewport width at ${width}x${height}`, async ({ page }) => {
      await page.goto('/dashboard');
      await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
      const geometry = await page.evaluate(() => {
        const viewportWidth = document.documentElement.clientWidth;
        const shells = Array.from(document.querySelectorAll('.app-shell')).map((element) => {
          const box = element.getBoundingClientRect();
          return { left: box.left, right: box.right };
        });
        const main = document.querySelector('main')?.getBoundingClientRect();
        return { viewportWidth, shells, mainRight: main ? main.right : null };
      });

      expect(geometry.shells.length, 'the shell is missing').toBeGreaterThanOrEqual(2);
      for (const shell of geometry.shells) {
        expect(shell.left, 'the shell leaves a left margin').toBeLessThanOrEqual(1);
        expect(shell.right, 'the shell leaves a right margin').toBeGreaterThanOrEqual(
          geometry.viewportWidth - 1,
        );
      }
      expect(geometry.mainRight, 'the main column has no bounding box').not.toBeNull();
      expect(
        Math.abs((geometry.mainRight as number) - (geometry.viewportWidth - SHELL_GUTTER_PX)),
        'the main column does not reach the 16px right gutter',
      ).toBeLessThanOrEqual(1);
    });

    test(`keeps the help guide at a readable measure at ${width}x${height}`, async ({ page }) => {
      await page.goto('/help');
      const card = page
        .locator('section')
        .filter({ has: page.getByRole('heading', { name: 'First time here?', exact: true }) });
      const box = await card.boundingBox();
      expect(box, 'the help card has no bounding box').not.toBeNull();
      expect(box!.width, 'the help prose stretches across the full shell').toBeLessThanOrEqual(
        HELP_MEASURE_PX + 1,
      );
    });

    test(`pins the data-table header inside its 70vh scroll box at ${width}x${height}`, async ({
      page,
    }) => {
      await page.goto('/reports/project-register');
      const shell = page.locator('.data-table-scroll').first();
      await expect(shell).toBeVisible();
      const box = await shell.boundingBox();
      expect(box, 'the data-table scroll box has no bounding box').not.toBeNull();
      expect(box!.height, 'the data-table scroll box exceeds 70vh').toBeLessThanOrEqual(
        height * 0.7 + 2,
      );

      const scroll = await shell.evaluate((element) => ({
        overflowY: getComputedStyle(element).overflowY,
        scrollHeight: element.scrollHeight,
        clientHeight: element.clientHeight,
      }));
      expect(scroll.overflowY).toBe('auto');
      expect(scroll.scrollHeight, 'the report table should overflow the scroll box').toBeGreaterThan(
        scroll.clientHeight,
      );

      const header = shell.locator('thead th').first();
      const headerBefore = await header.boundingBox();
      expect(headerBefore, 'the table header has no bounding box').not.toBeNull();
      await shell.evaluate((element) => {
        element.scrollTop = 200;
      });
      await expect
        .poll(async () => Math.round((await header.boundingBox())!.y))
        .toBeLessThanOrEqual(Math.round(headerBefore!.y) + 2);
      const headerAfter = await header.boundingBox();
      expect(Math.abs(headerAfter!.y - headerBefore!.y)).toBeLessThanOrEqual(2);
    });

    // A narrow window may scroll a table — that is the safety net the table
    // shell documents. At 1440 and above the seven Rupiah columns have to fit,
    // and a header clipped mid-word is the failure this asserts against.
    if (width >= 1440) {
      test(`fits the execution table at ${width}x${height}`, async ({ page }) => {
        await page.goto('/dashboard');
        const table = page.locator('table').filter({ hasText: 'Current-year spend' }).first();
        await expect(table).toBeVisible();

        // Walk up to whichever element actually scrolls, so the assertion does
        // not depend on the exact wrapper the table shell happens to render.
        const overflow = await table.evaluate((el) => {
          let node = el.parentElement as HTMLElement | null;
          while (node && !/(auto|scroll)/.test(getComputedStyle(node).overflowX)) {
            node = node.parentElement;
          }
          return node ? node.scrollWidth - node.clientWidth : null;
        });

        expect(overflow, 'the execution table has no scroll container').not.toBeNull();
        expect(
          overflow as number,
          'the execution table scrolls sideways inside its card',
        ).toBeLessThanOrEqual(1);
      });
    }
  });
}
