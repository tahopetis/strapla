'use client';

import { formatMoneySigned, type InstanceSettings } from '@/domain/instance-settings';
import { useInstanceSettings } from './settings-provider';

/**
 * A monetary figure in the instance's currency (issue #131). It is a client
 * component because the configured currency reaches the browser through the
 * settings provider; every server page can still render it, and the defaults
 * reproduce the original `Rp` output exactly.
 */
export function Money({
  value,
  settings,
  className,
}: {
  value: number | null | undefined;
  /** Explicit override for tests or a surface outside the app shell. */
  settings?: InstanceSettings;
  className?: string;
}) {
  const provided = useInstanceSettings();
  return (
    <span className={`tabular-nums ${className ?? ''}`}>
      {value === null || value === undefined
        ? '—'
        : formatMoneySigned(value, settings ?? provided)}
    </span>
  );
}
