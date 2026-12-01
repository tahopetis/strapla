import type { Metadata } from 'next';
import Link from 'next/link';
import { Form, SelectField, SubmitButton, TextField } from '@/components/form';
import { Card, Flash, PageHeader } from '@/components/ui';
import { formatMoney } from '@/domain/instance-settings';
import { getInstanceSettings } from '@/server/settings/instance';
import { saveInstanceSettingsAction } from '@/server/settings/actions';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Instance settings' };

const linkClass =
  'text-slate-700 underline decoration-slate-300 underline-offset-2 hover:text-slate-900';

const MINOR_UNIT_OPTIONS = [
  { value: '0', label: '0 — whole units (Rupiah, Yen)' },
  { value: '1', label: '1 — one decimal place' },
  { value: '2', label: '2 — two decimal places (Dollar, Euro)' },
  { value: '3', label: '3 — three decimal places' },
];

/**
 * Administration -> Instance settings (issue #131).
 *
 * A self-hosted installation configures its time zone and currency here instead
 * of editing source. The change is audited; the stored amounts are interpreted
 * in the configured currency's minor unit, so the default `IDR`/0 keeps every
 * existing whole-Rupiah figure exactly as it was.
 */
export default async function InstanceSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; message?: string }>;
}) {
  const { error, message } = await searchParams;
  const settings = await getInstanceSettings();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Instance settings"
        description="The time zone and currency this installation displays. Existing amounts stay valid: the defaults describe whole Rupiah, exactly as before."
        actions={
          <Link href="/admin" className="text-sm text-slate-600 hover:text-slate-900">
            ← Administration
          </Link>
        }
      />
      <Flash error={error} message={message} />

      <Card
        title="Locale and currency"
        description="Used by every page, report and export this instance renders."
      >
        <Form action={saveInstanceSettingsAction} className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Time zone"
            name="timeZone"
            defaultValue={settings.timeZone}
            required
            maxLength={64}
            hint="IANA zone name, for example Asia/Jakarta or America/New_York."
          />
          <TextField
            label="Number locale"
            name="locale"
            defaultValue={settings.locale}
            required
            maxLength={35}
            hint="Controls grouping and the currency symbol, for example id-ID or en-US."
          />
          <TextField
            label="Currency code"
            name="currencyCode"
            defaultValue={settings.currencyCode}
            required
            maxLength={3}
            hint="Three-letter ISO 4217 code, for example IDR or USD."
          />
          <SelectField
            label="Minor units"
            name="minorUnits"
            options={MINOR_UNIT_OPTIONS}
            defaultValue={String(settings.minorUnits)}
            required
            hint="Decimal places of the currency. 0 for whole Rupiah; 2 for Dollar cents."
          />
          <div className="sm:col-span-2">
            <SubmitButton pendingLabel="Saving…">Save settings</SubmitButton>
          </div>
        </Form>
      </Card>

      <Card
        title="What changes"
        description="Money is stored as a whole number in the currency's smallest unit."
      >
        <p className="text-sm text-slate-700">
          An amount of <span className="font-mono">1.234.567</span> currently renders as{' '}
          <strong>{formatMoney(1_234_567, settings)}</strong>. Switching to a two-decimal currency
          reinterprets stored integers as its minor unit (cents), so a self-hosted instance configures
          its currency before entering data, or keeps whole Rupiah and the 0 minor unit.
        </p>
        <p className="mt-3 text-sm text-slate-700">
          The time zone affects every displayed date and time; stored timestamps stay UTC.
        </p>
        <p className="mt-4 text-sm">
          <Link href="/admin/audit" className={linkClass}>
            Every change is recorded in the audit trail
          </Link>
          .
        </p>
      </Card>
    </div>
  );
}
