'use client';

import { DataTable } from '@/components/data-table';
import { Form, HiddenField, SubmitButton, TextField, useFieldState } from '@/components/form';
import { Money, Td, Th } from '@/components/ui';
import {
  saveOpeningReconciliationAction,
  signOffOpeningBalancesAction,
} from '@/server/plan/opening-reconciliation-actions';

export interface ReconciliationControlField {
  name: string;
  label: string;
  app: number;
}

const controlInputClass =
  'block w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500';

/**
 * The control totals and the one-time sign-off (W5b). Both are client forms so
 * a refused save returns the spreadsheet figures the user typed and puts the
 * message under the offending control total.
 */
export function OpeningReconciliationForms({
  planId,
  fields,
  initialValues,
  priorYear,
}: {
  planId: string;
  fields: readonly ReconciliationControlField[];
  initialValues: Record<string, number> | null;
  priorYear: number;
}) {
  return (
    <div className="mt-5 space-y-5">
      <Form action={saveOpeningReconciliationAction} className="space-y-4">
        <HiddenField name="planId" value={planId} />
        <DataTable tableKey="reconciliation-controls" filterConfig={{ auto: false }}>
          <thead>
            <tr>
              <Th>Control total</Th>
              <Th>Spreadsheet total</Th>
              <Th>Strapla</Th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {fields.map((field) => (
              <ControlTotalRow key={field.name} field={field} initialValue={initialValues?.[field.name]} />
            ))}
          </tbody>
        </DataTable>
        <TextField
          label="Reason for change"
          name="reason"
          required
          maxLength={1000}
          placeholder="Why the control totals changed"
        />
        <SubmitButton>Save control totals</SubmitButton>
      </Form>

      {initialValues ? (
        <Form
          action={signOffOpeningBalancesAction}
          className="space-y-3 rounded border border-slate-200 bg-slate-50 p-4"
        >
          <HiddenField name="planId" value={planId} />
          <p className="text-sm font-medium text-slate-800">Sign off the opening balances</p>
          <p className="text-xs text-slate-600">
            Signing off is final; later corrections on records are audited edits. A non-zero difference is
            allowed but its reason is recorded.
          </p>
          <TextField
            label="Sign-off reason"
            name="reason"
            required
            maxLength={1000}
            placeholder={`Reconciled to the FY${priorYear} control totals`}
          />
          <SubmitButton>Sign off opening balances</SubmitButton>
        </Form>
      ) : null}
    </div>
  );
}

function ControlTotalRow({
  field,
  initialValue,
}: {
  field: ReconciliationControlField;
  initialValue?: number;
}) {
  const { echo, error, errorId, describedBy, invalid } = useFieldState(field.name);
  const value = echo ?? (initialValue === undefined ? '' : String(initialValue));

  return (
    <tr>
      <Td>{field.label}</Td>
      <Td>
        <input
          name={field.name}
          inputMode="numeric"
          required
          defaultValue={value}
          placeholder="0"
          aria-invalid={invalid}
          aria-describedby={describedBy()}
          className={controlInputClass}
        />
        {error ? (
          <span id={errorId} className="mt-1 block text-xs font-medium text-red-700">
            {error}
          </span>
        ) : null}
      </Td>
      <Td className="whitespace-nowrap">
        <Money value={field.app} />
      </Td>
    </tr>
  );
}
