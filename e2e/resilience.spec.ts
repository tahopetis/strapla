import { expect, test } from '@playwright/test';
import { SESSION_COOKIE } from '../src/server/auth/cookie';
import { ADMIN } from './support/auth';
import { mintExpiredSessionToken, withSql } from './support/db';

/**
 * Resilience boundaries: an ended session is explained on the sign-in screen,
 * a session that merely expired is treated the same way, and an unknown URL
 * lands on the styled 404 rather than the framework default.
 *
 * The cases are independent of the planning data: the invalid and expired
 * cookies only need the users and sessions tables to exist (CI migrates a fresh
 * database), and the 404 case needs no database access at all.
 */
test('an ended session lands on sign-in with an explanation @t3', async ({ context, page }) => {
  const baseURL = test.info().project.use.baseURL ?? 'http://127.0.0.1:3000';
  await context.addCookies([{ name: SESSION_COOKIE, value: 'e2e-invalid-session', url: baseURL }]);

  await page.goto('/dashboard');

  await expect(page).toHaveURL(/\/login\?reason=ended/);
  await expect(page.getByRole('status')).toContainText('Your session ended');
});

test('an expired session is refused even though the cookie and the row exist @t3', async ({
  context,
  page,
}) => {
  const baseURL = test.info().project.use.baseURL ?? 'http://127.0.0.1:3000';
  // A real session row for the administrator, already past its expiry: only
  // the expiry predicate in the session lookup can reject it.
  const adminId = await withSql(async (sql) => {
    const rows = await sql<{ id: string }[]>`select id from users where email = ${ADMIN.email}`;
    const id = rows[0]?.id;
    if (!id) throw new Error(`The foundation administrator ${ADMIN.email} is missing.`);
    return id;
  });
  const token = await mintExpiredSessionToken(adminId);
  await context.addCookies([{ name: SESSION_COOKIE, value: token, url: baseURL }]);

  await page.goto('/dashboard');

  await expect(page).toHaveURL(/\/login\?reason=ended/);
  await expect(page.getByRole('status')).toContainText('Your session ended');
});

test('an unknown URL shows the styled 404 page @t3', async ({ page }) => {
  const response = await page.goto('/this-page-does-not-exist');

  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Go to the app' })).toBeVisible();
});
