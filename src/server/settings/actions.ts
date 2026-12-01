'use server';

import { getDb } from '@/db/client';
import { instanceSettings } from '@/db/schema';
import { instanceSettingsSchema } from '@/domain/inputs';
import { normaliseInstanceSettings } from '@/domain/instance-settings';
import { invalidFormState, parseFormResult, type FormState } from '@/lib/form-state';
import { actionUser, finishWith } from '@/server/actions/common';
import { recordAudit } from '@/server/audit';
import { getInstanceSettings } from './instance';

const SETTINGS_PAGE = '/admin/settings';

/**
 * Saves the instance presentation settings (issue #131): time zone, locale,
 * currency and its minor unit. Validation asks the runtime (`Intl`) and refuses
 * unknown zones, locales and currencies before anything is written, so a typo
 * cannot make every page throw. The change is audited with the before/after
 * values; the settings belong to the instance, so the entity id is the
 * singleton row rather than a user.
 */
export async function saveInstanceSettingsAction(
  previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await actionUser();
  const form = parseFormResult(instanceSettingsSchema, formData);
  if (!form.ok) {
    return invalidFormState(
      previous,
      form.fieldErrors,
      form.values,
      form.formError ?? Object.values(form.fieldErrors)[0],
    );
  }

  let settings;
  try {
    settings = normaliseInstanceSettings({
      timeZone: form.data.timeZone,
      locale: form.data.locale,
      currencyCode: form.data.currencyCode,
      minorUnits: Number(form.data.minorUnits),
    });
  } catch (error) {
    return invalidFormState(
      previous,
      {},
      form.values,
      error instanceof Error ? error.message : 'Check the settings.',
    );
  }

  const before = await getInstanceSettings();

  await getDb().transaction(async (tx) => {
    await tx
      .insert(instanceSettings)
      .values({ id: 'default', ...settings, updatedBy: user.id })
      .onConflictDoUpdate({
        target: instanceSettings.id,
        set: { ...settings, updatedBy: user.id, updatedAt: new Date() },
      });
    await recordAudit(tx, {
      actorUserId: user.id,
      action: 'instance_settings_update',
      entityType: 'instance_settings',
      entityId: 'default',
      before: { ...before },
      after: { ...settings },
    });
  });

  finishWith(SETTINGS_PAGE, 'Instance settings saved.');
}
