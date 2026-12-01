import type { Metadata } from 'next';
import Link from 'next/link';
import { ConfirmDialog } from '@/components/confirm-dialog';
import {
  CheckboxField,
  Form,
  HiddenField,
  ReasonField,
  SelectField,
  SubmitButton,
  TextAreaField,
  TextField,
} from '@/components/form';
import { Badge, Card, EmptyState, Flash, PageHeader, secondaryButtonClass } from '@/components/ui';
import {
  CUSTOM_FIELD_ENTITIES,
  CUSTOM_FIELD_TYPES,
  customFieldEntityLabel,
  customFieldTypeLabel,
  type CustomFieldEntityType,
} from '@/domain/custom-fields';
import { formatDate } from '@/lib/format';
import { requireUser } from '@/server/auth/session';
import {
  createCustomFieldAction,
  moveCustomFieldAction,
  removeCustomFieldAction,
  restoreCustomFieldAction,
  updateCustomFieldAction,
} from '@/server/custom-fields/actions';
import {
  listArchivedCustomFields,
  listCustomFieldDefinitionsWithUsage,
  type ArchivedCustomField,
  type CustomFieldWithUsage,
} from '@/server/custom-fields/data';
import { getInstanceSettings } from '@/server/settings/instance';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Custom fields' };

const typeOptions = CUSTOM_FIELD_TYPES.map((type) => ({
  value: type,
  label: customFieldTypeLabel(type),
}));

function AddFieldForm({ entityType }: { entityType: CustomFieldEntityType }) {
  return (
    <details className="mt-4 border-t border-slate-100 pt-4">
      <summary className="cursor-pointer text-sm font-medium text-slate-700">Add a field</summary>
      <Form action={createCustomFieldAction} className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <HiddenField name="entityType" value={entityType} />
        <TextField label="Field name" name="name" required maxLength={80} placeholder="Procurement method" />
        <SelectField label="Type" name="type" options={typeOptions} defaultValue="text" required />
        <CheckboxField label="Required" name="required" />
        <TextField
          label="Example value"
          name="example"
          maxLength={200}
          placeholder="Open tender"
          hint="Optional: must match the field type. Shown in the field row and as the opening-import template example."
        />
        <div className="sm:col-span-2 lg:col-span-4">
          <TextAreaField
            label="Description"
            name="description"
            required
            rows={2}
            hint="Shown under the field on forms and in the administration list."
          />
        </div>
        <div className="sm:col-span-2 lg:col-span-4">
          <SubmitButton>Add field</SubmitButton>
        </div>
      </Form>
    </details>
  );
}

/**
 * One Move up / Move down control of a field row (#73). At the end of the
 * entity's active sequence the swap would be a no-op, so the control renders as
 * a disabled button instead of a form: the edge is visible but cannot be
 * submitted. The move forms sit in the row beside the edit details and the
 * remove dialog rather than nested inside them.
 */
function MoveFieldButton({
  id,
  direction,
  disabled,
}: {
  id: string;
  direction: 'up' | 'down';
  disabled: boolean;
}) {
  const label = direction === 'up' ? 'Move up' : 'Move down';
  if (disabled) {
    return (
      <button
        type="button"
        disabled
        className={`${secondaryButtonClass} disabled:cursor-not-allowed disabled:opacity-60`}
      >
        {label}
      </button>
    );
  }
  return (
    <Form action={moveCustomFieldAction}>
      <HiddenField name="id" value={id} />
      <HiddenField name="direction" value={direction} />
      <SubmitButton variant="secondary" pendingLabel="Moving…">
        {label}
      </SubmitButton>
    </Form>
  );
}

function FieldRow({
  field,
  isFirst,
  isLast,
}: {
  field: CustomFieldWithUsage;
  isFirst: boolean;
  isLast: boolean;
}) {
  return (
    <li className="rounded border border-slate-200 px-4 py-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium">
            {field.name} {field.required ? <Badge tone="warning">required</Badge> : null}
          </p>
          <p className="mt-1 text-sm text-slate-600">{field.description}</p>
          <p className="mt-1 font-mono text-xs text-slate-500">key: {field.key}</p>
          {field.example ? (
            <p className="mt-1 text-sm text-slate-600">Example: {field.example}</p>
          ) : null}
          <p className="mt-1 text-sm text-slate-600">{activeUsageLabel(field.recordsWithValue)}</p>
        </div>
        <Badge>{customFieldTypeLabel(field.type)}</Badge>
      </div>

      <div className="mt-4 grid gap-6 lg:grid-cols-2">
        <div className="flex flex-wrap items-center gap-2 lg:col-span-2">
          <MoveFieldButton id={field.id} direction="up" disabled={isFirst} />
          <MoveFieldButton id={field.id} direction="down" disabled={isLast} />
        </div>

        <details>
          <summary className="cursor-pointer text-sm font-medium text-slate-700">Edit field</summary>
          <Form action={updateCustomFieldAction} className="mt-4 grid gap-3 sm:grid-cols-2">
            <HiddenField name="id" value={field.id} />
            {/* The update schema extends the create schema, which requires the entity type. */}
            <HiddenField name="entityType" value={field.entityType} />
            <TextField label="Field name" name="name" defaultValue={field.name} required maxLength={80} />
            <SelectField
              label="Type"
              name="type"
              options={typeOptions}
              defaultValue={field.type}
              required
              hint="The type can only change while every recorded value stays valid."
            />
            <CheckboxField label="Required" name="required" defaultChecked={field.required} />
            <TextField
              label="Example value"
              name="example"
              defaultValue={field.example}
              maxLength={200}
              hint="Must match the field type. Shown in the field row and the import template."
            />
            <div className="sm:col-span-2">
              <TextAreaField label="Description" name="description" defaultValue={field.description} required rows={2} />
            </div>
            <div className="sm:col-span-2">
              <ReasonField hint="Required: recorded in the audit trail." />
            </div>
            <div className="sm:col-span-2">
              <SubmitButton>Save field</SubmitButton>
            </div>
          </Form>
        </details>

        <div className="flex items-start">
          <ConfirmDialog
            action={removeCustomFieldAction}
            triggerLabel="Remove field"
            title={`Remove “${field.name}”?`}
            consequence={`${activeUsageLabel(field.recordsWithValue)}. Removing the field archives it, so it leaves forms, record pages, reports and exports while the values already recorded stay in place; it can be restored from the Archived fields section.`}
            confirmLabel="Remove field"
            pendingLabel="Removing…"
          >
            <HiddenField name="id" value={field.id} />
            <ReasonField hint="Recorded in the audit trail." />
          </ConfirmDialog>
        </div>
      </div>
    </li>
  );
}

/** "1 record" / "2 records": the noun the two usage sentences share. */
function recordCount(count: number): string {
  return `${count} ${count === 1 ? 'record' : 'records'}`;
}

/** How many records currently hold a value; repeated in the remove confirmation (#76). */
function activeUsageLabel(recordsWithValue: number): string {
  if (recordsWithValue === 0) return 'Used by no records';
  return `Used by ${recordCount(recordsWithValue)}`;
}

/** What a restore would bring back into view: the count of records holding a value. */
function archivedUsageLabel(recordsWithValue: number): string {
  if (recordsWithValue === 0) return 'No recorded values';
  return `${recordCount(recordsWithValue)} with a value`;
}

function ArchivedFieldRow({ field, timeZone }: { field: ArchivedCustomField; timeZone: string }) {
  return (
    <li className="rounded border border-slate-200 bg-slate-50 px-4 py-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium">{field.name}</p>
          <p className="mt-1 font-mono text-xs text-slate-500">key: {field.key}</p>
          <p className="mt-1 text-sm text-slate-600">
            Archived {formatDate(field.archivedAt, timeZone)} — {field.archivedReason}
          </p>
          <p className="mt-1 text-sm text-slate-600">{archivedUsageLabel(field.recordsWithValue)}</p>
        </div>
        <Badge>{customFieldTypeLabel(field.type)}</Badge>
      </div>

      <div className="mt-4">
        <ConfirmDialog
          action={restoreCustomFieldAction}
          triggerLabel="Restore field"
          title={`Restore “${field.name}”?`}
          consequence="Restoring puts the field back on forms, record pages, reports and exports; the recorded values show again."
          confirmLabel="Restore field"
          pendingLabel="Restoring…"
        >
          <HiddenField name="id" value={field.id} />
          <ReasonField hint="Required: recorded in the audit trail." />
        </ConfirmDialog>
      </div>
    </li>
  );
}

function EntityCard({
  entityType,
  fields,
  archivedFields,
  timeZone,
}: {
  entityType: CustomFieldEntityType;
  fields: CustomFieldWithUsage[];
  archivedFields: ArchivedCustomField[];
  timeZone: string;
}) {
  return (
    <Card
      title={customFieldEntityLabel(entityType)}
      description="Extra typed fields on this record type. Values are metadata only."
      actions={<Badge>{fields.length}</Badge>}
    >
      {fields.length === 0 ? (
        <EmptyState>
          {archivedFields.length === 0
            ? 'No extra fields on this record type yet.'
            : 'No active fields on this record type; the archived ones are below.'}
        </EmptyState>
      ) : (
        <ul aria-label="Active fields" className="space-y-3">
          {fields.map((field, index) => (
            <FieldRow
              key={field.id}
              field={field}
              isFirst={index === 0}
              isLast={index === fields.length - 1}
            />
          ))}
        </ul>
      )}

      {archivedFields.length > 0 ? (
        <div className="mt-6 border-t border-slate-100 pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-slate-900">Archived fields</h3>
            <Badge>{archivedFields.length}</Badge>
          </div>
          <ul aria-label="Archived fields" className="mt-3 space-y-3">
            {archivedFields.map((field) => (
              <ArchivedFieldRow key={field.id} field={field} timeZone={timeZone} />
            ))}
          </ul>
        </div>
      ) : null}

      <AddFieldForm entityType={entityType} />
    </Card>
  );
}

export default async function CustomFieldsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; message?: string }>;
}) {
  const { error, message } = await searchParams;
  await requireUser();
  const settings = await getInstanceSettings();
  const [fields, archived] = await Promise.all([
    listCustomFieldDefinitionsWithUsage(),
    listArchivedCustomFields(),
  ]);

  return (
    <div>
      <PageHeader
        title="Custom fields"
        description="Define extra typed fields on plan records and show them on forms, record pages, reports and exports."
        actions={
          <Link href="/admin" className="text-sm text-slate-600 hover:text-slate-900">
            ← Administration
          </Link>
        }
      />
      <Flash error={error} message={message} />

      <div className="space-y-6">
        <Card title="What custom fields are" description="Metadata that never touches the money rules.">
          <ul className="list-disc space-y-2 pl-5 text-sm text-slate-700">
            <li>
              Each field has a name, a stable machine key, a type (text, number or date), a required
              flag, a description and an optional example value.
            </li>
            <li>Every definition, change, removal and restore is recorded in the audit trail.</li>
            <li>
              Removing a field archives it; its recorded values stay and it can be restored from
              Archived fields.
            </li>
            <li>
              Custom fields never change budgets, remaining amounts, flags, allocations or any existing
              report total. They are extra information, not extra accounting.
            </li>
            <li>One deployment belongs to one organisation, so fields apply to this deployment only.</li>
          </ul>
        </Card>

        {CUSTOM_FIELD_ENTITIES.map((entity) => (
          <EntityCard
            key={entity.type}
            entityType={entity.type}
            fields={fields.filter((field) => field.entityType === entity.type)}
            archivedFields={archived.filter((field) => field.entityType === entity.type)}
            timeZone={settings.timeZone}
          />
        ))}
      </div>
    </div>
  );
}
