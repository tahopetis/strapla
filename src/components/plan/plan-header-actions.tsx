import type { ReactNode } from 'react';
import { StatusBadge } from '@/components/ui';

/** The plan lifecycle states the header can show. */
type PlanStatus = 'draft' | 'active' | 'archived' | 'closed';

/**
 * The page header carries the plan status and the caller's extra actions, such
 * as the close-year or back links. The activation form is not part of the
 * header: a plan is activated from the strip below its register, next to the
 * records the activation freezes (`PlanActivationFooter`).
 */
export function PlanHeaderActions({
  status,
  children,
}: {
  status: PlanStatus;
  /** Extra header actions, such as the close-year or back links. */
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-4">
      <StatusBadge status={status} />
      {children}
    </div>
  );
}
