'use client';

import {
  Fragment,
  createContext,
  useContext,
  useId,
  useActionState,
  type ReactNode,
} from 'react';
import { useFormStatus } from 'react-dom';
import { initialFormState, type FormAction, type FormState } from '@/lib/form-state';
import { currencySymbol, moneyFieldHint } from '@/domain/instance-settings';
import { OWNER_MAX_LENGTH } from '@/domain/owner';
import { useInstanceSettings } from './settings-provider';
import {
  dangerButtonClass,
  inputBaseClass,
  inputClass,
  labelClass,
  primaryButtonClass,
  secondaryButtonClass,
} from './ui';

/**
 * Shared form pattern (W5b): a client `<Form>` wires `useActionState` to a
 * server action that returns validation state, and the fields read that state
 * from context so each message lands under the input that caused it.
 *
 * Uncontrolled inputs are remounted whenever the action returns state (React
 * resets a form after its action runs); the remount re-applies the echoed
 * values, so a refused submission never loses what the user typed.
 */

export interface FormStateValue {
  state: FormState;
  pending: boolean;
}

const FormContext = createContext<FormStateValue | null>(null);

function useFormContext(): FormStateValue | null {
  return useContext(FormContext);
}

/**
 * Provides the submitted state to fields outside `<Form>` — the confirmation
 * dialog and any hand-built form that uses `useActionState` directly.
 */
export function FormStateProvider({
  value,
  children,
}: {
  value: FormStateValue;
  children: ReactNode;
}) {
  return <FormContext.Provider value={value}>{children}</FormContext.Provider>;
}

/** The error for one input, when the surrounding `<Form>` has one. */
export function useFieldError(name: string): string | undefined {
  return useFormContext()?.state.fieldErrors?.[name];
}

/** The value last submitted for one input, when the surrounding `<Form>` has it. */
export function useFormEcho(name: string): string | undefined {
  const context = useFormContext();
  if (!context || context.state.attempt === 0) return undefined;
  return context.state.values?.[name];
}

/** The form-level message (a business rule or a recognized server failure). */
export function FormMessage({ state }: { state: FormState }) {
  if (!state.message) return null;
  return (
    <div
      role="alert"
      className="col-span-full rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800"
    >
      {state.message}
    </div>
  );
}

/**
 * A form whose server action returns `FormState` on refusal. On success the
 * action redirects as before, so this component only ever renders failures.
 */
export function Form({
  action,
  children,
  className,
  initial,
}: {
  action: FormAction;
  children: ReactNode;
  className?: string;
  initial?: FormState;
}) {
  const [state, formAction, pending] = useActionState(action, initial ?? initialFormState);

  return (
    <form action={formAction} className={className}>
      <FormContext.Provider value={{ state, pending }}>
        <FormMessage state={state} />
        <Fragment key={state.attempt}>{children}</Fragment>
      </FormContext.Provider>
    </form>
  );
}

export interface FieldState {
  /** The message raised for this input. */
  error: string | undefined;
  /** The value last submitted for this input, when a form surrounds it. */
  echo: string | undefined;
  errorId: string;
  hintId: string;
  /** aria-describedby for the input: its hint, its error, or both. */
  describedBy: (hasHint?: boolean) => string | undefined;
  invalid: true | undefined;
}

/**
 * The per-input wiring shared by every field: the message, the echoed value
 * and the aria ids. Exported because raw inputs outside the standard field
 * components (settlement rows, control-total rows, registry fields) need the
 * same behaviour.
 */
export function useFieldState(name: string): FieldState {
  const error = useFieldError(name);
  const echo = useFormEcho(name);
  const instanceId = useId();
  const errorId = `${instanceId}-error`;
  const hintId = `${instanceId}-hint`;
  return {
    error,
    echo,
    errorId,
    hintId,
    describedBy: (hasHint = false) =>
      [hasHint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined,
    invalid: error ? true : undefined,
  };
}

function FieldHint({ id, children }: { id: string; children: ReactNode }) {
  return (
    <span id={id} className="mt-1 block text-xs text-slate-500">
      {children}
    </span>
  );
}

function FieldErrorText({ id, error }: { id: string; error?: string }) {
  if (!error) return null;
  return (
    <span id={id} className="mt-1 block text-xs font-medium text-red-700">
      {error}
    </span>
  );
}

export function TextField({
  label,
  name,
  defaultValue,
  required,
  type = 'text',
  placeholder,
  hint,
  autoComplete,
  maxLength,
  minLength,
  className,
}: {
  label: string;
  name: string;
  defaultValue?: string | null;
  required?: boolean;
  type?: 'text' | 'email' | 'password' | 'number' | 'date' | 'url';
  placeholder?: string;
  hint?: ReactNode;
  autoComplete?: string;
  maxLength?: number;
  minLength?: number;
  className?: string;
}) {
  const { error, echo, errorId, hintId, describedBy, invalid } = useFieldState(name);
  // A password is never echoed back into the DOM.
  const value = type === 'password' ? undefined : (echo ?? defaultValue ?? undefined);

  return (
    <label className={`${labelClass} field block${className ? ` ${className}` : ''}`}>
      <span className="field-label block">{label}</span>
      <span className="field-control block">
        <input
          name={name}
          type={type}
          defaultValue={value}
          required={required}
          placeholder={placeholder}
          autoComplete={autoComplete}
          maxLength={maxLength}
          minLength={minLength}
          aria-invalid={invalid}
          aria-describedby={describedBy(Boolean(hint))}
          className={inputClass}
        />
        {hint ? <FieldHint id={hintId}>{hint}</FieldHint> : null}
        <FieldErrorText id={errorId} error={error} />
      </span>
    </label>
  );
}

/**
 * The shared Owner input (issue #165): a trimmed free-text owner with an
 * optional suggestion list. Every Owner surface — strategic initiative, annual
 * program, project and recurring ops item — uses this component so the
 * datalist behaves the same and the typed value is echoed on a refused save.
 * The suggestions are advisory only; any value is still accepted and saved.
 */
export function OwnerField({
  label = 'Owner',
  name = 'owner',
  defaultValue,
  suggestions = [],
  maxLength = OWNER_MAX_LENGTH,
  required,
  hint = 'Optional: choose an owner used in this plan or type a new one.',
  placeholder,
  className,
}: {
  label?: string;
  name?: string;
  defaultValue?: string | null;
  suggestions?: readonly string[];
  maxLength?: number;
  required?: boolean;
  hint?: ReactNode;
  placeholder?: string;
  className?: string;
}) {
  const { error, echo, errorId, hintId, describedBy, invalid } = useFieldState(name);
  const listId = `${useId()}-owners`;
  const value = echo ?? defaultValue ?? undefined;

  return (
    <label className={`${labelClass} field block${className ? ` ${className}` : ''}`}>
      <span className="field-label block">{label}</span>
      <span className="field-control block">
        <input
          name={name}
          type="text"
          defaultValue={value}
          required={required}
          placeholder={placeholder}
          list={listId}
          maxLength={maxLength}
          aria-invalid={invalid}
          aria-describedby={describedBy(Boolean(hint))}
          className={inputClass}
        />
        <datalist id={listId}>
          {suggestions.map((suggestion) => (
            <option key={suggestion} value={suggestion} />
          ))}
        </datalist>
        {hint ? <FieldHint id={hintId}>{hint}</FieldHint> : null}
        <FieldErrorText id={errorId} error={error} />
      </span>
    </label>
  );
}

export function MoneyField({
  label,
  name,
  defaultValue,
  required,
  hint,
  className,
}: {
  label: string;
  name: string;
  defaultValue?: number | null;
  required?: boolean;
  hint?: ReactNode;
  className?: string;
}) {
  const { error, echo, errorId, hintId, describedBy, invalid } = useFieldState(name);
  const settings = useInstanceSettings();
  const value =
    echo ?? (defaultValue === null || defaultValue === undefined ? undefined : String(defaultValue));

  return (
    <label className={`${labelClass} field block${className ? ` ${className}` : ''}`}>
      <span className="field-label block">{label}</span>
      <span className="field-control block">
        <span className="mt-1 flex items-center gap-2">
          <span className="text-sm text-slate-500">{currencySymbol(settings)}</span>
          <input
            name={name}
            inputMode="numeric"
            defaultValue={value}
            required={required}
            placeholder="0"
            aria-invalid={invalid}
            aria-describedby={describedBy(true)}
            className={inputBaseClass}
          />
        </span>
        <FieldHint id={hintId}>
          {moneyFieldHint(settings)} {hint ?? null}
        </FieldHint>
        <FieldErrorText id={errorId} error={error} />
      </span>
    </label>
  );
}

export function TextAreaField({
  label,
  name,
  defaultValue,
  required,
  rows = 3,
  hint,
  placeholder,
  className,
}: {
  label: string;
  name: string;
  defaultValue?: string | null;
  required?: boolean;
  rows?: number;
  hint?: ReactNode;
  placeholder?: string;
  className?: string;
}) {
  const { error, echo, errorId, hintId, describedBy, invalid } = useFieldState(name);
  const value = echo ?? defaultValue ?? undefined;

  return (
    <label className={`${labelClass} field block${className ? ` ${className}` : ''}`}>
      <span className="field-label block">{label}</span>
      <span className="field-control block">
        <textarea
          name={name}
          defaultValue={value}
          required={required}
          rows={rows}
          placeholder={placeholder}
          aria-invalid={invalid}
          aria-describedby={describedBy(Boolean(hint))}
          className={inputClass}
        />
        {hint ? <FieldHint id={hintId}>{hint}</FieldHint> : null}
        <FieldErrorText id={errorId} error={error} />
      </span>
    </label>
  );
}

export interface SelectOption {
  value: string;
  label: string;
}

export function SelectField({
  label,
  name,
  options,
  defaultValue,
  required,
  placeholder,
  hint,
  className,
}: {
  label: string;
  name: string;
  options: SelectOption[];
  defaultValue?: string | null;
  required?: boolean;
  placeholder?: string;
  hint?: ReactNode;
  className?: string;
}) {
  const { error, echo, errorId, hintId, describedBy, invalid } = useFieldState(name);
  const value = echo ?? defaultValue ?? '';

  return (
    <label className={`${labelClass} field block${className ? ` ${className}` : ''}`}>
      <span className="field-label block">{label}</span>
      <span className="field-control block">
        <select
          name={name}
          defaultValue={value}
          required={required}
          aria-invalid={invalid}
          aria-describedby={describedBy(Boolean(hint))}
          className={inputClass}
        >
          {placeholder ? (
            <option value="" disabled={required}>
              {placeholder}
            </option>
          ) : null}
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        {hint ? <FieldHint id={hintId}>{hint}</FieldHint> : null}
        <FieldErrorText id={errorId} error={error} />
      </span>
    </label>
  );
}

/**
 * A checkbox that submits the same "off"/"on" pair the custom-field registry
 * expects. The hidden input guarantees a value when unchecked.
 */
export function CheckboxField({
  label,
  name,
  defaultChecked,
  hint,
  className,
}: {
  label: string;
  name: string;
  defaultChecked?: boolean;
  hint?: ReactNode;
  className?: string;
}) {
  const { error, echo, errorId, hintId, describedBy, invalid } = useFieldState(name);
  const checked = echo === undefined ? Boolean(defaultChecked) : echo === 'on';

  return (
    <label className={`${labelClass} field block${className ? ` ${className}` : ''}`}>
      <span className="field-label block">{label}</span>
      <span className="field-control block">
        <input type="hidden" name={name} value="off" />
        <span className="mt-1 flex h-9 items-center">
          <input
            type="checkbox"
            name={name}
            value="on"
            defaultChecked={checked}
            aria-invalid={invalid}
            aria-describedby={describedBy(Boolean(hint))}
            className="h-4 w-4 rounded border-slate-300"
          />
        </span>
        {hint ? <FieldHint id={hintId}>{hint}</FieldHint> : null}
        <FieldErrorText id={errorId} error={error} />
      </span>
    </label>
  );
}

export function ReasonField({
  name = 'reason',
  hint,
  className,
}: {
  name?: string;
  hint?: ReactNode;
  className?: string;
}) {
  return (
    <TextAreaField
      label="Reason for change"
      name={name}
      required
      rows={2}
      hint={hint ?? 'Required: recorded in the audit trail.'}
      className={className}
    />
  );
}

export function HiddenField({ name, value }: { name: string; value: string }) {
  return <input type="hidden" name={name} value={value} />;
}

/**
 * Submit button that disables itself and names the wait while the form is
 * pending, so a slow save never looks like a dead click and a double click
 * cannot create a duplicate record.
 */
export function SubmitButton({
  children,
  pendingLabel = 'Saving…',
  variant = 'primary',
  className,
}: {
  children: ReactNode;
  pendingLabel?: string;
  variant?: 'primary' | 'secondary' | 'danger';
  className?: string;
}) {
  const { pending } = useFormStatus();
  const baseClassName =
    variant === 'secondary'
      ? secondaryButtonClass
      : variant === 'danger'
        ? dangerButtonClass
        : primaryButtonClass;

  return (
    <button
      type="submit"
      disabled={pending}
      aria-busy={pending || undefined}
      className={`${className ?? baseClassName} disabled:cursor-not-allowed disabled:opacity-60`}
    >
      {pending ? pendingLabel : children}
    </button>
  );
}
