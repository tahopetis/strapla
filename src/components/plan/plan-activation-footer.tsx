import { Form, HiddenField, ReasonField, SubmitButton } from '@/components/form';
import type { FormAction } from '@/lib/form-state';

const ACTIVATION_PENDING_LABEL = 'Activating…';

export interface PlanActivation {
  action: FormAction;
  /** Submitted as `id`, the key both activation actions expect. */
  id: string;
  label: string;
  hint?: string;
  /** Same-plan return URL carrying the active tab and table state. */
  returnTo?: string;
}

/**
 * The activation form as a strip attached to the register it freezes: the card
 * footer below the table, full width, shown only while a draft plan can be
 * activated. It reuses the same server action and reason field the header form
 * used, so the audit entry is unchanged and a refused submission keeps the
 * typed reason under an inline error.
 */
export function PlanActivationFooter({ action, id, label, hint, returnTo }: PlanActivation) {
  return (
    <div role="group" aria-label="Plan activation">
      <Form action={action} className="flex flex-wrap items-end gap-3">
        <HiddenField name="id" value={id} />
        {returnTo ? <HiddenField name="returnTo" value={returnTo} /> : null}
        <div className="max-w-2xl flex-1 basis-64">
          <ReasonField hint={hint} />
        </div>
        <SubmitButton pendingLabel={ACTIVATION_PENDING_LABEL}>{label}</SubmitButton>
      </Form>
    </div>
  );
}
