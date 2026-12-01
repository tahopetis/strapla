import { cache } from 'react';
import { eq } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { instanceSettings } from '@/db/schema';
import {
  DEFAULT_INSTANCE_SETTINGS,
  type InstanceSettings,
} from '@/domain/instance-settings';

/**
 * The instance's presentation settings, read once per request (issue #131).
 *
 * The table is a singleton and optional: a fresh installation has no row, and
 * every page then renders exactly as it did before the setting existed. The
 * loader is wrapped in React's `cache`, so a page that needs it in several
 * server components still issues one query.
 */
export const getInstanceSettings = cache(async (): Promise<InstanceSettings> => {
  const rows = await getDb()
    .select({
      timeZone: instanceSettings.timeZone,
      locale: instanceSettings.locale,
      currencyCode: instanceSettings.currencyCode,
      minorUnits: instanceSettings.minorUnits,
    })
    .from(instanceSettings)
    .where(eq(instanceSettings.id, 'default'))
    .limit(1);
  const row = rows[0];
  if (!row) return DEFAULT_INSTANCE_SETTINGS;
  // A stored value was validated when it was written; empty strings can only
  // come from a manual edit, so fall back per field instead of failing a page.
  return {
    timeZone: row.timeZone || DEFAULT_INSTANCE_SETTINGS.timeZone,
    locale: row.locale || DEFAULT_INSTANCE_SETTINGS.locale,
    currencyCode: row.currencyCode || DEFAULT_INSTANCE_SETTINGS.currencyCode,
    minorUnits:
      Number.isInteger(row.minorUnits) && row.minorUnits >= 0 && row.minorUnits <= 3
        ? row.minorUnits
        : DEFAULT_INSTANCE_SETTINGS.minorUnits,
  };
});
