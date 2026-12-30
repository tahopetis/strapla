import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { DataTable } from '@/components/data-table';
import { Card, PageHeader } from '@/components/ui';
import { readTableState, writeTableState } from '@/lib/data-table';
import { formatDateTime } from '@/lib/format';
import { auditActionLabel, auditEntityTypeLabel } from '@/domain/audit-labels';
import {
  countAuditEntries,
  listAuditActions,
  listAuditActors,
  listAuditEntries,
  listAuditEntityTypes,
} from '@/server/admin/queries';
import { getInstanceSettings } from '@/server/settings/instance';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Audit trail' };

const AUDIT_TABLE = 'audit';
const FILTER_KEYS = ['entityType', 'action', 'actor'] as const;
const LEGACY_KEYS = ['q', 'entityType', 'action', 'actor', 'page', 'size'] as const;
const LEGACY_TO_NAMESPACED: Record<(typeof LEGACY_KEYS)[number], string> = {
  q: `${AUDIT_TABLE}.q`,
  entityType: `${AUDIT_TABLE}.entityType`,
  action: `${AUDIT_TABLE}.action`,
  actor: `${AUDIT_TABLE}.actor`,
  page: `${AUDIT_TABLE}.page`,
  size: `${AUDIT_TABLE}.size`,
};

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function AuditTrailPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = await searchParams;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(raw)) {
    if (Array.isArray(value)) {
      for (const item of value) params.append(key, item);
    } else if (value !== undefined) {
      params.append(key, value);
    }
  }
  const legacyParams = new URLSearchParams();
  let hasLegacy = false;
  for (const key of LEGACY_KEYS) {
    if (raw[key] !== undefined) {
      hasLegacy = true;
      const value = firstValue(raw[key]);
      if (value !== undefined) legacyParams.set(LEGACY_TO_NAMESPACED[key], value);
    }
  }
  const hasNamespaced = LEGACY_KEYS.some((key) => raw[LEGACY_TO_NAMESPACED[key]] !== undefined);
  const state = readTableState(
    hasLegacy && !hasNamespaced ? legacyParams : params,
    AUDIT_TABLE,
    FILTER_KEYS,
  );

  if (hasLegacy) {
    const preserved = new URLSearchParams();
    for (const [key, value] of params) {
      if (!(LEGACY_KEYS as readonly string[]).includes(key)) preserved.append(key, value);
    }
    const canonical = writeTableState(preserved, AUDIT_TABLE, state, FILTER_KEYS);
    const query = canonical.toString();
    redirect(`/admin/audit${query ? `?${query}` : ''}`);
  }

  const settings = await getInstanceSettings();
  const filters = {
    entityType: state.filters.entityType || undefined,
    actorUserId: state.filters.actor || undefined,
    action: state.filters.action || undefined,
    q: state.q.trim() || undefined,
  };
  const [total, entityTypes, actors, actions] = await Promise.all([
    countAuditEntries(filters),
    listAuditEntityTypes(),
    listAuditActors(),
    listAuditActions(),
  ]);
  const hasActiveFilters = Boolean(
    filters.q || filters.entityType || filters.action || filters.actorUserId,
  );
  const totalPages = Math.max(1, Math.ceil(total / state.size));
  const page = Math.min(state.page, totalPages);
  const entries =
    total === 0
      ? []
      : await listAuditEntries({
          ...filters,
          limit: state.size,
          offset: (page - 1) * state.size,
        });

  const exportParams = new URLSearchParams();
  if (filters.q) exportParams.set('q', filters.q);
  if (filters.entityType) exportParams.set('entityType', filters.entityType);
  if (filters.action) exportParams.set('action', filters.action);
  if (filters.actorUserId) exportParams.set('actor', filters.actorUserId);
  const exportHref = `/admin/audit/export${exportParams.toString() ? `?${exportParams.toString()}` : ''}`;

  return (
    <div>
      <PageHeader
        title="Audit trail"
        description="Append-only record of every change: actor, action, entity, before/after values and reason."
        actions={
          <div className="flex items-center gap-4">
            <Link
              href={exportHref}
              className="rounded border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Export CSV
            </Link>
            <Link href="/admin" className="text-sm text-slate-600 hover:text-slate-900">
              ← Administration
            </Link>
          </div>
        }
      />

      <Card
        title="Entries"
        description={`${total} ${hasActiveFilters ? 'matching ' : ''}${total === 1 ? 'entry' : 'entries'}. Newest first; values open in place.`}
      >
        <DataTable
          tableKey={AUDIT_TABLE}
          server={{
            total,
            page,
            size: state.size,
            q: state.q,
            debounceMs: 250,
            selects: [
              {
                name: 'entityType',
                label: 'Entity type',
                value: state.filters.entityType ?? '',
                allLabel: 'All entity types',
                options: entityTypes.map((type) => ({
                  value: type,
                  label: auditEntityTypeLabel(type),
                })),
              },
              {
                name: 'action',
                label: 'Action',
                value: state.filters.action ?? '',
                allLabel: 'All actions',
                options: actions.map((action) => ({
                  value: action,
                  label: auditActionLabel(action),
                })),
              },
              {
                name: 'actor',
                label: 'Actor',
                value: state.filters.actor ?? '',
                allLabel: 'All actors',
                options: actors,
              },
            ],
          }}
        >
          <thead>
            <tr className="text-left text-xs uppercase tracking-wide text-slate-500">
              <th className="py-2 pr-4">When</th>
              <th className="py-2 pr-4">Actor</th>
              <th className="py-2 pr-4">Action</th>
              <th className="py-2 pr-4">Entity</th>
              <th className="py-2 pr-4">Reason</th>
              <th className="py-2">Values</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {entries.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-3 text-sm text-slate-600">
                  No audit entries match the filter.
                </td>
              </tr>
            ) : (
              entries.map((row) => (
                <tr key={row.entry.id}>
                  <td className="py-3 pr-4 whitespace-nowrap text-slate-600">
                    {formatDateTime(row.entry.createdAt, settings.timeZone)}
                  </td>
                  <td className="py-3 pr-4 whitespace-nowrap">
                    {row.actorName ?? 'system'}
                    {row.actorEmail ? (
                      <p className="text-xs text-slate-500">{row.actorEmail}</p>
                    ) : null}
                  </td>
                  <td className="py-3 pr-4 whitespace-nowrap font-medium">
                    {auditActionLabel(row.entry.action)}
                  </td>
                  <td className="py-3 pr-4">
                    <p>{auditEntityTypeLabel(row.entry.entityType)}</p>
                    <p className="break-all font-mono text-[11px] text-slate-500">{row.entry.entityId}</p>
                  </td>
                  <td className="py-3 pr-4 text-slate-600">{row.entry.reason ?? '—'}</td>
                  <td className="py-3">
                    <details>
                      <summary className="cursor-pointer text-xs text-slate-500">Show values</summary>
                      <div className="mt-2 grid max-w-xl gap-2">
                        <div>
                          <p className="text-xs font-medium text-slate-500">Before</p>
                          <pre className="overflow-x-auto whitespace-pre-wrap break-words text-[11px] leading-4 text-slate-600">
                            {row.entry.before ? JSON.stringify(row.entry.before, null, 1) : '—'}
                          </pre>
                        </div>
                        <div>
                          <p className="text-xs font-medium text-slate-500">After</p>
                          <pre className="overflow-x-auto whitespace-pre-wrap break-words text-[11px] leading-4 text-slate-600">
                            {row.entry.after ? JSON.stringify(row.entry.after, null, 1) : '—'}
                          </pre>
                        </div>
                      </div>
                    </details>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </DataTable>
      </Card>
    </div>
  );
}
