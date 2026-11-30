import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is required to run migrations');
  process.exit(1);
}

/**
 * Reference data seeded once, into an empty table. Administrators then own the
 * list (charter §4, BR-22; issue #107): they add, rename, reorder and retire
 * categories in Administration -> Spend categories. Re-inserting the defaults on
 * every container start would resurrect a category that was renamed or
 * deactivated, so the seed runs only when the table is empty.
 */
const DEFAULT_SPEND_CATEGORIES = [
  'Hardware',
  'Software & Licenses',
  'Cloud & Hosting',
  'Professional Services',
  'Maintenance & Support',
  'Connectivity',
  'Training',
  'Other',
];

const sql = postgres(url, { max: 1, onnotice: () => {} });
try {
  await migrate(drizzle(sql), { migrationsFolder: './drizzle' });
  const [{ count }] = await sql`select count(*)::int as count from spend_categories`;
  if (count === 0) {
    for (const [index, name] of DEFAULT_SPEND_CATEGORIES.entries()) {
      await sql`insert into spend_categories (name, sort_order) values (${name}, ${index}) on conflict (name) do nothing`;
    }
  }
  console.log(
    count === 0
      ? 'migrations applied; reference data seeded'
      : 'migrations applied; spend categories left untouched',
  );
} finally {
  await sql.end({ timeout: 5 });
}
