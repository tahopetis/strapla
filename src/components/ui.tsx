import Link from 'next/link';
import type { ReactNode } from 'react';
import { formatRupiahSigned } from '@/domain/money';

export const inputClass =
  'mt-1 block w-full rounded border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500';

export const labelClass = 'block text-sm font-medium text-slate-700';

export const primaryButtonClass =
  'inline-flex items-center justify-center rounded bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900';

export const secondaryButtonClass =
  'inline-flex items-center justify-center rounded border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900';

export const dangerButtonClass =
  'inline-flex items-center justify-center rounded border border-red-300 bg-white px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700';

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description ? <div className="mt-1 text-sm text-slate-600">{description}</div> : null}
      </div>
      {actions ? (
        <div role="group" aria-label="Page header actions" className="flex flex-wrap gap-2">
          {actions}
        </div>
      ) : null}
    </div>
  );
}

export function Card({
  title,
  description,
  actions,
  children,
  footer,
  className,
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  /** A full-width strip below the body, attached to the card's edges. */
  footer?: ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-lg border border-slate-200 bg-white ${className ?? ''}`}>
      {title ? (
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
            {description ? <p className="mt-1 text-sm text-slate-600">{description}</p> : null}
          </div>
          {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
        </header>
      ) : null}
      <div className="p-5">{children}</div>
      {footer ? (
        <div className="border-t border-slate-200 bg-slate-50 px-5 py-4">{footer}</div>
      ) : null}
    </section>
  );
}

export function Flash({ error, message }: { error?: string; message?: string }) {
  if (!error && !message) return null;
  return (
    <div className="mb-5 space-y-2">
      {error ? (
        <p role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </p>
      ) : null}
      {message ? (
        <p role="status" className="rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          {message}
        </p>
      ) : null}
    </div>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <p className="rounded border border-dashed border-slate-300 px-4 py-6 text-sm text-slate-600">{children}</p>;
}

/**
 * The plan and report tables share one shell: a horizontally scrollable wrapper
 * (a safety net on a narrow window) around a full-width table. Header cells use
 * the uppercase label treatment; body cells carry the standard padding so a row
 * only has to add what is specific to it (`whitespace-nowrap`, a right alignment).
 */
export function Table({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className="overflow-x-auto">
      <table className={`min-w-full divide-y divide-slate-200 text-sm ${className ?? ''}`}>{children}</table>
    </div>
  );
}

export function Th({ children, className }: { children?: ReactNode; className?: string }) {
  return (
    <th
      scope="col"
      className={`px-4 py-2 text-left text-xs font-medium uppercase tracking-wide text-slate-500 first:pl-0 last:pr-0 ${className ?? ''}`}
    >
      {children}
    </th>
  );
}

export function Td({
  children,
  className,
  colSpan,
}: {
  children?: ReactNode;
  className?: string;
  /** Spans the body cell across a sub-row, such as a record's additional fields. */
  colSpan?: number;
}) {
  return (
    <td colSpan={colSpan} className={`px-4 py-3 align-top first:pl-0 last:pr-0 ${className ?? ''}`}>
      {children}
    </td>
  );
}

type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

const toneClasses: Record<Tone, string> = {
  neutral: 'bg-slate-100 text-slate-700',
  success: 'bg-emerald-100 text-emerald-800',
  warning: 'bg-amber-100 text-amber-800',
  danger: 'bg-red-100 text-red-800',
  info: 'bg-sky-100 text-sky-800',
};

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center rounded px-2 py-0.5 text-xs font-medium ${toneClasses[tone]}`}>
      {children}
    </span>
  );
}

export function StatusBadge({ status }: { status: 'draft' | 'active' | 'archived' | 'closed' }) {
  const tone: Tone =
    status === 'active' ? 'success' : status === 'draft' ? 'info' : status === 'closed' ? 'neutral' : 'neutral';
  return <Badge tone={tone}>{status}</Badge>;
}

/**
 * A fiscal-year badge that links to the annual plan page it names (W1a). The
 * screen-reader text makes the destination explicit without lengthening the
 * visible badge; hovering gives the same hint for sighted users.
 */
export function AnnualPlanBadge({
  annualPlanId,
  tone,
  children,
}: {
  annualPlanId: string;
  tone?: Tone;
  children: ReactNode;
}) {
  return (
    <Link
      href={`/plan/annual/${annualPlanId}`}
      title="Open the annual plan"
      className="inline-flex rounded transition-opacity hover:opacity-80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
    >
      <Badge tone={tone}>
        {children}
        <span className="sr-only"> annual plan</span>
      </Badge>
    </Link>
  );
}

export function Money({ value, className }: { value: number | null | undefined; className?: string }) {
  return (
    <span className={`tabular-nums ${className ?? ''}`}>
      {value === null || value === undefined ? '—' : formatRupiahSigned(value)}
    </span>
  );
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <p className="text-xs uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 text-xl font-semibold">{value}</p>
      {hint ? <p className="mt-1 text-xs text-slate-500">{hint}</p> : null}
    </div>
  );
}
