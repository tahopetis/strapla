'use client';

import {
  startTransition,
  useActionState,
  useState,
  type FormEvent,
} from 'react';
import { Modal } from '@/components/modal';
import {
  Td,
  Th,
  inputClass,
  labelClass,
  primaryButtonClass,
  secondaryButtonClass,
} from '@/components/ui';
import {
  PLAN_IMPORT_DATA_SETS,
  PLAN_IMPORT_PARENT_LABELS,
  type PlanImportDataSetId,
  type PlanImportParentKind,
} from '@/lib/plan-import/field-list';
import { MAX_IMPORT_FILE_BYTES } from '@/lib/import/limits';
import type { PlanImportPendingRow } from '@/server/plan/plan-import-plan';
import { planImportAction } from '@/server/plan/plan-import-actions';
import type { PlanImportState } from '@/server/plan/plan-import-types';
import { matchIntendedParent, type PlanImportParentOption } from '@/lib/plan-import/wiring';

/**
 * The plan-data import popup (#110, #129).
 *
 * One data set per run, three steps: template + upload, validation (dry run,
 * every bad row by line, nothing written), then wiring and commit. Programs and
 * projects pick their parent in the third step's table; an allocation shows the
 * program it derives from read-only. Unticked rows are skipped, so a partial
 * file can be imported, and whatever is imported is fully wired.
 *
 * The server action owns the scope guard, the parsing, the parent re-validation
 * and the transactional write; this component only holds the wizard state and
 * never posts anything but the file, the load reason, the ticked lines and the
 * parent id of each one.
 */

const STEP_LABELS = ['Template and upload', 'Validate', 'Wire and commit'] as const;

export interface PlanImportWizardProps {
  scope: 'strategic-plan' | 'annual-plan';
  /** The plan id the scope needs; exactly one of the two is set. */
  strategicPlanId?: string;
  annualPlanId?: string;
  /** The year the reason convention and the template use. */
  fiscalYear: number;
  dataSets: readonly PlanImportDataSetId[];
  /** Per-data-set availability from the server guards; a blocked set is listed with its reason. */
  dataSetStatus?: Partial<
    Record<PlanImportDataSetId, { available: boolean; message: string | null }>
  >;
  parentOptions: {
    strategicInitiatives: readonly PlanImportParentOption[];
    annualPrograms: readonly PlanImportParentOption[];
  };
  /** The refusal that blocks the whole entry, or null when it is open. */
  guardError?: string | null;
  triggerLabel?: string;
  /** Same-plan return URL carrying the active tab and table state. */
  returnTo?: string;
}

export function PlanImportWizard(props: PlanImportWizardProps) {
  return (
    <Modal
      triggerLabel={props.triggerLabel ?? 'Import data'}
      triggerClassName={secondaryButtonClass}
      title="Import plan data"
      description="Template, upload and validate, then wire every row to its parent and commit."
      className="max-w-5xl"
    >
      <PlanImportWizardBody {...props} />
    </Modal>
  );
}

function PlanImportWizardBody({
  scope,
  strategicPlanId,
  annualPlanId,
  fiscalYear,
  dataSets,
  dataSetStatus,
  parentOptions,
  guardError,
  returnTo,
}: PlanImportWizardProps) {
  const [state, formAction, pending] = useActionState(planImportAction, {
    status: 'idle',
  } as PlanImportState);
  const [dataSet, setDataSet] = useState<PlanImportDataSetId>(
    dataSets[0] ?? 'strategic-initiatives',
  );
  const [reference, setReference] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const fileTooLarge = selectedFile !== null && selectedFile.size > MAX_IMPORT_FILE_BYTES;
  // The rows the user chose to wire. Kept in state rather than derived from the
  // action result, so a refused commit keeps the wiring table on screen while
  // the errors render above it.
  const [wiredRows, setWiredRows] = useState<PlanImportPendingRow[] | null>(null);
  const [wiringStarted, setWiringStarted] = useState(false);
  const [ticks, setTicks] = useState<ReadonlySet<number>>(new Set());
  const [parents, setParents] = useState<Record<number, string>>({});

  const dataSetChoices = dataSets.map((id) => PLAN_IMPORT_DATA_SETS[id]);
  const definition = PLAN_IMPORT_DATA_SETS[dataSet];
  const parentKind: PlanImportParentKind = definition.parent;
  const choices =
    parentKind === 'strategic-initiative'
      ? parentOptions.strategicInitiatives
      : parentKind === 'annual-program'
        ? parentOptions.annualPrograms
        : [];
  const selectedStatus = dataSetStatus?.[dataSet];
  const blocked = Boolean(guardError) || (selectedStatus ? !selectedStatus.available : false);
  const templateBase =
    scope === 'strategic-plan'
      ? '/plan/strategic/import/template'
      : `/plan/annual/${annualPlanId}/import/template`;
  // The template link is built from the server-provided option list, never from
  // the select's DOM value: a manipulated control cannot inject a URL here.
  const templateDataSet =
    dataSetChoices.find((choice) => choice.id === dataSet)?.id ?? dataSetChoices[0]?.id ?? 'annual-programs';
  const templateHref = `${templateBase}?dataSet=${templateDataSet}`;

  // The last result is only rendered for the data set it belongs to: changing
  // the data set must never show the previous set's rows.
  const stateMatchesDataSet =
    (state.status === 'valid' || state.status === 'invalid') && state.dataSet === dataSet;
  const reviewRows =
    wiringStarted && wiredRows
      ? wiredRows
      : stateMatchesDataSet && state.status === 'valid'
        ? state.rows
        : [];
  const showRows =
    (stateMatchesDataSet && state.status === 'valid') ||
    (wiringStarted && wiredRows !== null);
  const tickedRows = reviewRows.filter((row) => ticks.has(row.line));
  const needsParent =
    parentKind === 'strategic-initiative' || parentKind === 'annual-program';
  const missingParent = needsParent
    ? tickedRows.filter((row) => !parents[row.line])
    : [];
  const stepReached = guardError
    ? 0
    : wiringStarted
      ? 3
      : state.status === 'valid' || state.status === 'invalid'
        ? 2
        : 1;

  const chooseDataSet = (next: PlanImportDataSetId) => {
    setDataSet(next);
    setWiredRows(null);
    setWiringStarted(false);
    setTicks(new Set());
    setParents({});
  };

  const chooseFile = (file: File | null) => {
    setSelectedFile(file);
    setWiredRows(null);
    setWiringStarted(false);
  };

  const beginWiring = () => {
    if (state.status !== 'valid') return;
    const rows = state.rows;
    const initialTicks = new Set<number>();
    const initialParents: Record<number, string> = {};
    for (const row of rows) {
      initialTicks.add(row.line);
      if (needsParent) {
        const match = matchIntendedParent(row.intendedParent, choices);
        if (match) initialParents[row.line] = match;
      }
    }
    setTicks(initialTicks);
    setParents(initialParents);
    setWiredRows(rows);
    setWiringStarted(true);
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (fileTooLarge) return;
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const intent = submitter?.value === 'load' ? 'load' : 'validate';

    const formData = new FormData();
    formData.set('dataSet', dataSet);
    formData.set('reference', reference);
    if (scope === 'strategic-plan') {
      formData.set('strategicPlanId', strategicPlanId ?? '');
    } else {
      formData.set('annualPlanId', annualPlanId ?? '');
      if (returnTo) formData.set('returnTo', returnTo);
    }
    formData.set('intent', intent);
    if (selectedFile) formData.set('file', selectedFile);

    if (intent === 'validate') {
      setWiredRows(null);
      setWiringStarted(false);
    } else {
      const wiring: Record<string, string> = {};
      for (const row of tickedRows) {
        const parentId = parents[row.line];
        if (parentId) wiring[String(row.line)] = parentId;
      }
      formData.set('selectedLines', JSON.stringify(tickedRows.map((row) => row.line)));
      formData.set('wiring', JSON.stringify(wiring));
    }

    startTransition(() => formAction(formData));
  };

  if (guardError) {
    return (
      <p className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
        {guardError}
      </p>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <ol className="flex flex-wrap gap-4 text-xs font-medium text-slate-500">
        {STEP_LABELS.map((label, index) => {
          const step = index + 1;
          const current = step === stepReached;
          const done = step < stepReached;
          return (
            <li
              key={label}
              className={
                current
                  ? 'text-slate-900'
                  : done
                    ? 'text-emerald-700'
                    : 'text-slate-400'
              }
            >
              {step}. {label}
              {done ? ' ✓' : ''}
            </li>
          );
        })}
      </ol>

      <section className="rounded border border-slate-200 bg-slate-50 p-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>
            Data set
            <select
              name="dataSet"
              value={dataSet}
              onChange={(event) =>
                chooseDataSet(event.target.value as PlanImportDataSetId)
              }
              disabled={pending || dataSets.length === 1}
              className={inputClass}
            >
              {dataSetChoices.map((choice) => (
                <option key={choice.id} value={choice.id}>
                  {choice.title}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-xs text-slate-500">{definition.description}</span>
            {selectedStatus && !selectedStatus.available && selectedStatus.message ? (
              <span role="alert" className="mt-1 block text-xs font-medium text-amber-800">
                {selectedStatus.message}
              </span>
            ) : null}
          </label>
          <label className={labelClass}>
            Load reason
            <input
              name="reference"
              maxLength={160}
              value={reference}
              onChange={(event) => setReference(event.target.value)}
              placeholder="Board approval / import reference"
              required
              className={inputClass}
            />
            <span className="mt-1 block text-xs text-slate-500">
              Every imported record stores{' '}
              <code className="font-mono">
                Plan data — FY{fiscalYear} import / &lt;reference&gt;
              </code>{' '}
              as its audit reason.
            </span>
          </label>
        </div>

        <p className="mt-4 text-sm font-medium text-slate-800">1. Template</p>
        <p className="mt-1 text-sm text-slate-600">
          Headers, type rules, example row and the load reason convention. Custom fields defined
          under Administration are included as columns.
        </p>
        <p className="mt-2 flex gap-4 text-sm font-medium">
          <a
            href={`${templateHref}&format=csv`}
            className="underline decoration-slate-300 underline-offset-2 hover:text-slate-900"
          >
            CSV template
          </a>
          <a
            href={`${templateHref}&format=xlsx`}
            className="underline decoration-slate-300 underline-offset-2 hover:text-slate-900"
          >
            XLSX template
          </a>
        </p>

        <p className="mt-4 text-sm font-medium text-slate-800">2. Upload and validate</p>
        <label className={`${labelClass} mt-2 block`}>
          CSV or XLSX file
          <input
            type="file"
            name="file"
            accept=".csv,.xlsx"
            onChange={(event) => chooseFile(event.currentTarget.files?.[0] ?? null)}
            className="mt-1 block w-full text-sm text-slate-700 file:mr-3 file:rounded file:border-0 file:bg-slate-900 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-white"
          />
          {selectedFile ? (
            <span className="mt-1 block text-xs text-slate-500">
              Selected: <span className="font-mono">{selectedFile.name}</span> — retained for the
              commit step.
            </span>
          ) : null}
          {fileTooLarge ? (
            <span role="alert" className="mt-1 block text-xs font-medium text-red-700">
              The file is larger than 10 MB. Choose a smaller file.
            </span>
          ) : null}
          <span className="mt-1 block text-xs text-slate-500">
            The file is parsed first. Unknown columns and every bad row are reported by line;
            nothing is written by a validation.
          </span>
        </label>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="submit"
            name="intent"
            value="validate"
            className={secondaryButtonClass}
            disabled={pending || blocked || !selectedFile || fileTooLarge}
          >
            Validate file
          </button>
          {pending ? <span className="text-sm text-slate-600">Working…</span> : null}
        </div>
      </section>

      {state.status === 'error' ? (
        <p role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {state.message}
        </p>
      ) : null}

      {stateMatchesDataSet && state.status === 'invalid' ? (
        <div role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          <p className="font-medium">
            {definition.title}: {state.errors.length} problem(s); nothing was written.
          </p>
          <ul className="mt-2 space-y-1">
            {state.errors.slice(0, 100).map((error) => (
              <li key={`${error.line}-${error.column}-${error.message}`}>
                <span className="font-mono text-xs">
                  line {error.line} · {error.column}
                </span>{' '}
                — {error.message}
              </li>
            ))}
          </ul>
          {state.errors.length > 100 ? (
            <p className="mt-2 text-xs">…and {state.errors.length - 100} more.</p>
          ) : null}
        </div>
      ) : null}

      {showRows ? (
        <section className="rounded border border-slate-200 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm font-medium text-slate-800">
              {wiringStarted ? '3. Wire and commit' : '2. Validated rows'}
            </p>
            <p className="text-xs text-slate-500">
              {reviewRows.length} row(s) validated; nothing written yet.
            </p>
          </div>

          {wiringStarted ? (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <Th className="w-10">Import</Th>
                    <Th>Line</Th>
                    <Th>Code</Th>
                    <Th>Name</Th>
                    <Th>{PLAN_IMPORT_PARENT_LABELS[parentKind] || 'Parent'}</Th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {reviewRows.map((row) => {
                    const ticked = ticks.has(row.line);
                    return (
                      <tr key={row.line} className={ticked ? '' : 'opacity-60'}>
                        <Td>
                          <input
                            type="checkbox"
                            aria-label={`Import line ${row.line}`}
                            checked={ticked}
                            onChange={(event) => {
                              const next = new Set(ticks);
                              if (event.currentTarget.checked) next.add(row.line);
                              else next.delete(row.line);
                              setTicks(next);
                            }}
                          />
                        </Td>
                        <Td className="font-mono text-xs">{row.line}</Td>
                        <Td className="font-mono">{row.code}</Td>
                        <Td>{row.name ?? '—'}</Td>
                        <Td>
                          {parentKind === 'derived-annual-program' ? (
                            <span className="font-mono text-xs">
                              {row.derivedParent ?? '—'}
                            </span>
                          ) : parentKind === 'none' ? (
                            <span className="text-xs text-slate-500">
                              {dataSet === 'strategic-initiatives' ? 'The plan itself' : 'No parent'}
                            </span>
                          ) : (
                            <select
                              aria-label={`${PLAN_IMPORT_PARENT_LABELS[parentKind]} for line ${row.line}`}
                              value={parents[row.line] ?? ''}
                              onChange={(event) =>
                                setParents((current) => ({
                                  ...current,
                                  [row.line]: event.target.value,
                                }))
                              }
                              disabled={!ticked}
                              className={inputClass}
                            >
                              <option value="">Select…</option>
                              {choices.map((choice) => (
                                <option key={choice.value} value={choice.value}>
                                  {choice.label}
                                </option>
                              ))}
                            </select>
                          )}
                          {row.intendedParent ? (
                            <span className="mt-1 block text-xs text-slate-500">
                              Intended: <span className="font-mono">{row.intendedParent}</span>
                            </span>
                          ) : null}
                        </Td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100 text-sm">
              {reviewRows.map((row) => (
                <li key={row.line} className="flex flex-wrap items-baseline gap-2 py-2">
                  <span className="font-mono text-xs text-slate-500">line {row.line}</span>
                  <span className="font-mono">{row.code}</span>
                  <span>{row.name ?? '—'}</span>
                  {row.intendedParent ? (
                    <span className="text-xs text-slate-500">
                      intended parent <span className="font-mono">{row.intendedParent}</span>
                    </span>
                  ) : null}
                  {row.derivedParent ? (
                    <span className="text-xs text-slate-500">
                      derives from <span className="font-mono">{row.derivedParent}</span>
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}

          <p className="mt-3 text-xs text-slate-500">
            The commit re-parses the file and re-validates every parent before writing. All ticked
            rows are written in one transaction, one audit entry per created record.
          </p>

          {needsParent && choices.length === 0 ? (
            <p className="mt-2 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              There is no {PLAN_IMPORT_PARENT_LABELS[parentKind]} to choose yet. Import or create
              one first.
            </p>
          ) : null}

          {missingParent.length > 0 ? (
            <p role="alert" className="mt-2 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              {missingParent.length} ticked row(s) have no {PLAN_IMPORT_PARENT_LABELS[parentKind]}{' '}
              selected.
            </p>
          ) : null}

          <div className="mt-4 flex flex-wrap items-center gap-3">
            {/* Distinct keys keep React from reusing this button across the
                switch and mutating its type to submit mid-click; without them
                the browser's default action commits the form as soon as the
                wiring table mounts. */}
            {wiringStarted ? (
              <button
                key="commit-import"
                type="submit"
                name="intent"
                value="load"
                className={primaryButtonClass}
                disabled={pending || tickedRows.length === 0 || missingParent.length > 0}
              >
                Import {tickedRows.length} row(s)
              </button>
            ) : (
              <button
                key="continue-wiring"
                type="button"
                onClick={beginWiring}
                className={primaryButtonClass}
              >
                Continue to wiring
              </button>
            )}
            {wiringStarted ? (
              <span className="text-xs text-slate-500">
                {tickedRows.length} of {reviewRows.length} row(s) ticked.
              </span>
            ) : needsParent ? (
              <span className="text-xs text-slate-500">
                The next step wires every row to its {PLAN_IMPORT_PARENT_LABELS[parentKind]}.
              </span>
            ) : null}
            {pending ? <span className="text-sm text-slate-600">Working…</span> : null}
          </div>
        </section>
      ) : null}
    </form>
  );
}
