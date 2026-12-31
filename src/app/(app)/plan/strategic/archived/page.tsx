import type { Metadata } from 'next';
import Link from 'next/link';
import { PlanNav } from '@/components/plan-nav';
import { DataTable } from '@/components/data-table';
import { Card, EmptyState, PageHeader, Td, Th } from '@/components/ui';
import { formatDate } from '@/lib/format';
import { listArchivedPlans } from '@/server/plan/queries';
import { getInstanceSettings } from '@/server/settings/instance';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Archived plans' };

const linkClass = 'text-slate-700 underline decoration-slate-300 underline-offset-2 hover:text-slate-900';

/**
 * The read-only register of ended plans (#109, ADR-0008). Each name opens the
 * plan's own read-only page; the archive date and reason come from the
 * status-change audit entry that archived it.
 */
export default async function ArchivedPlansPage() {
  const rows = await listArchivedPlans();
  const settings = await getInstanceSettings();

  return (
    <div>
      <PageHeader
        title="Archived plans"
        description="Strategic plans that ended. They stay readable and read-only."
      />
      <PlanNav />

      <Card>
        {rows.length === 0 ? (
          <EmptyState>No archived strategic plans.</EmptyState>
        ) : (
          <DataTable tableKey="archived-plans">
            <thead>
              <tr>
                <Th>Name</Th>
                <Th>Horizon</Th>
                <Th>Archived</Th>
                <Th>Reason</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((row) => (
                <tr key={row.plan.id}>
                  <Td className="font-medium">
                    <Link href={`/plan/strategic/${row.plan.id}`} className={linkClass}>
                      {row.plan.name}
                    </Link>
                  </Td>
                  <Td className="whitespace-nowrap">
                    {row.plan.startFiscalYear}–{row.plan.endFiscalYear}
                  </Td>
                  <Td className="whitespace-nowrap">
                    {row.archivedAt ? formatDate(row.archivedAt, settings.timeZone) : '—'}
                  </Td>
                  <Td>{row.archivedReason ?? '—'}</Td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        )}
      </Card>
    </div>
  );
}
